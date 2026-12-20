"""Flatten photographed treble staves, keeping the marks over and under each staff."""
import cv2
import numpy as np
from PIL import Image, ImageOps


def find_staves(ink):
    """Find five equally spaced runs through the middle of the page."""
    height, width = ink.shape
    half = max(12, width // 55)
    middle = width // 2
    profile = ink[:, middle - half:middle + half].mean(axis=1)
    peaks = np.flatnonzero((profile >= 0.34) & (profile >= np.roll(profile, 1))
                           & (profile > np.roll(profile, -1)))
    candidates = []
    for start in peaks:
        for end in peaks[(peaks > start + 23) & (peaks < start + min(width // 7, 320))]:
            gap = (end - start) / 4
            positions = np.linspace(start, end, 5)
            # A beam or a ledger line can be stronger than one of the five lines.
            tolerance = max(1, round(gap * 0.1))
            nearby = positions.round().astype(int)[:, None] + np.arange(-tolerance, tolerance + 1)
            scores = profile[nearby.clip(0, height - 1)].max(axis=1)
            if scores.min() > 0.30:
                candidates.append((scores.sum(), (start + end) / 2, gap))
    staves = []
    for score, center, gap in sorted(candidates, reverse=True):
        if all(abs(center - other) > 4.5 * max(space, gap) for other, space in staves):
            staves.append((center, gap))
    if not staves:
        raise ValueError("没有找到五线谱，请检查照片方向、对比度或用 staves 指定谱表中心与线距")
    return sorted(staves)


def straighten(gray, ink, staves):
    height, width = gray.shape
    step = max(12, width // 60)
    middle = width // 2
    x_grid = np.arange(width)
    displacements = []
    for center, gap in staves:
        # Follow a staff in both directions. Limit motion to less than half an interline
        # to avoid snapping to an adjacent staff line near the binding.
        offsets = {middle: 0.0}
        search = np.arange(-round(0.4 * gap), round(0.4 * gap) + 1)
        staff = center + gap * np.arange(-2, 3)
        for direction in (-1, 1):
            last = 0
            for x in range(middle + direction * step, width if direction > 0 else -1, direction * step):
                strip = ink[:, max(0, x - step // 2):x + step // 2 + 1].mean(axis=1)
                locs = np.rint(staff[:, None] + last + search).astype(int)
                weights = strip[locs.clip(0, height - 1)].mean(axis=0)
                if weights.max() > 0.25:
                    peak = weights > weights.max() * 0.82
                    last += np.average(search[peak], weights=weights[peak])
                offsets[x] = last
        xs = sorted(offsets)
        curve = np.interp(x_grid, xs, [offsets[x] for x in xs])
        displacements.append(cv2.GaussianBlur(curve[None, :], (0, 1), step * 0.6)[0])
    y_grid = np.arange(height, dtype=np.float32)
    map_y = np.empty_like(gray, dtype=np.float32)
    centers = [c for c, gap in staves]
    curves = np.array(displacements)
    for x in range(width):
        map_y[:, x] = y_grid + np.interp(y_grid, centers, curves[:, x])
    return cv2.remap(gray, np.tile(x_grid.astype(np.float32), (height, 1)), map_y,
                     cv2.INTER_CUBIC, borderMode=cv2.BORDER_CONSTANT, borderValue=255)


def split_rows(ink, staves):
    """Split in the quietest band between two systems, leaving the header in the full image."""
    h = ink.shape[0]
    occupancy = ink.sum(axis=1)
    cuts = [0]
    for (a, gap), (b, other_gap) in zip(staves, staves[1:]):
        lo, hi = round(a + gap * 3.2), round(b - other_gap * 3.2)
        if hi <= lo:
            raise ValueError("谱表间隔不够，请核对 staves")
        penalty = np.abs(np.arange(lo, hi) - (lo + hi) * 0.5) / (hi - lo)
        cuts.append(int(lo + np.argmin(occupancy[lo:hi] + penalty)))
    cuts.append(h)
    return cuts


def separate(ink, cuts, seams):
    """Insert whitespace where dynamics and fingerings overlap vertically."""
    cuts = cuts.copy()
    for i in range(len(cuts) - 2, 0, -1):
        edits = seams.get(str(i))
        if not edits:
            continue
        y = cuts[i]
        margin = max(abs(local_y - y) for left, right, local_y in edits) + 10
        split = np.full(ink.shape[1], y, dtype=int)
        for left, right, local_y in edits:
            if not cuts[i - 1] < local_y < cuts[i + 1]:
                raise ValueError("局部分行边界超出相邻行")
            split[left:right] = local_y
        if ink[split, np.arange(ink.shape[1])].any():
            raise ValueError(f"第 {i} 行下方切线穿过印刷内容，请调整 seams")
        padded = np.zeros((ink.shape[0] + 2 * margin, ink.shape[1]), dtype=bool)
        ys, xs = np.nonzero(ink)
        padded[ys + (ys >= split[xs]) * 2 * margin, xs] = True
        ink = padded
        cuts[i] += margin
        for j in range(i + 1, len(cuts)):
            cuts[j] += 2 * margin
    return ink, cuts


def clean(source, output, settings):
    with Image.open(source) as original:
        gray = np.asarray(ImageOps.exif_transpose(original).convert("L")).copy()
    for x1, y1, x2, y2 in settings.get("erase", []):
        gray[y1:y2, x1:x2] = 255
    # Estimate paper brightness locally, then suppress pencil and bleed-through.
    radius = max(11, gray.shape[1] // 85)
    background = cv2.dilate(gray, np.ones((radius, radius), np.uint8))
    normalized = cv2.divide(gray, cv2.GaussianBlur(background, (0, 0), radius / 3), scale=255)
    ink = normalized < 145
    staves = settings.get("staves") or find_staves(ink)
    if settings.get("straighten", True):
        normalized = straighten(normalized, ink, staves)
    for x1, y1, x2, y2 in settings.get("clear", []):
        normalized[y1:y2, x1:x2] = 255
    for x1, y1, x2, y2, cut in settings.get("thresholds", []):
        region = normalized[y1:y2, x1:x2]
        region[region > cut] = 255
    ink = (normalized <= settings.get("threshold", 138)).astype(np.uint8)
    spacing = np.median([gap for center, gap in staves])
    _, labels, stats, _ = cv2.connectedComponentsWithStats(ink, 8)
    keep = stats[:, cv2.CC_STAT_AREA] >= max(2, int(spacing * spacing * 0.014))
    keep[0] = False
    ink = keep[labels]
    cuts = settings.get("cuts") or split_rows(ink, staves)
    if len(cuts) != len(staves) + 1 or not all(
        0 <= top < center - 2 * gap < center + 2 * gap < bottom <= ink.shape[0]
        for top, bottom, (center, gap) in zip(cuts, cuts[1:], staves)
    ):
        raise ValueError("清图分行边界与识别出的谱表不一致")
    ink, cuts = separate(ink, cuts, settings.get("seams", {}))
    Image.fromarray(~ink).save(output)
    return {"cuts": cuts, "staves": [[float(x), float(y)] for x, y in staves]}
