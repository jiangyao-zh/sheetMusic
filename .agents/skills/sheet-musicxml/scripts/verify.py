"""Validate the single-staff MusicXML subset used by the manager's violin reviewer."""
from fractions import Fraction
import xml.etree.ElementTree as ET

LENGTHS = {"whole": 4, "half": 2, "quarter": 1, "eighth": Fraction(1, 2),
           "16th": Fraction(1, 4), "32nd": Fraction(1, 8), "64th": Fraction(1, 16)}


def verify(path, pages):
    root = ET.parse(path).getroot()
    if root.tag != "score-partwise" or len(root.findall("part")) != 1:
        raise ValueError("后台校对目前需要一条小提琴声部（score-partwise）")
    measures = root.findall("part/measure")
    divisions, fifths, meter = 0, 0, None
    systems, ties, slurs = [1], {}, set()
    pitches, rests, elapsed = 0, 0, Fraction(0)
    remaining_silence = 0
    for i, bar in enumerate(measures, 1):
        def require(condition, message):
            if not condition:
                raise ValueError(f"第 {i} 小节 {message}")

        require(bar.get("number") == str(i), "小节编号请从 1 连续递增")
        if i > 1:
            if bar.find('print[@new-page="yes"]') is not None:
                require(not remaining_silence, "多小节休止跨页，请按谱面拆分")
                systems.append(1)
            elif bar.find('print[@new-system="yes"]') is not None:
                require(not remaining_silence, "多小节休止跨行，请按谱面拆分")
                systems[-1] += 1
        require(not bar.findall("backup") and not bar.findall("forward"), "请合并同声部双音，处理多声部时序")
        divisions = int(bar.findtext("attributes/divisions", str(divisions)))
        fifths = int(bar.findtext("attributes/key/fifths", str(fifths)))
        time = bar.find("attributes/time")
        if time is not None:
            meter = Fraction(int(time.findtext("beats")) * 4, int(time.findtext("beat-type")))
        require(divisions > 0 and meter and meter > 0 and abs(fifths) <= 7, "缺少有效的 divisions、调号或拍号")
        silence = int(bar.findtext("attributes/measure-style/multiple-rest", "0"))
        if silence:
            require(not remaining_silence and silence > 1, "多小节休止长度无效")
            remaining_silence = silence
        if remaining_silence:
            require(len(bar.findall("note")) == 1 and bar.find('note/rest[@measure="yes"]') is not None,
                    "多小节休止范围内包含其他音符")
            remaining_silence -= 1
        repeat = bar.find('barline/repeat[@direction="backward"]')
        if repeat is not None:
            require(2 <= int(repeat.get("times", "2")) <= 16, "请检查反复次数")
        key = ("FCGDAEB" if fifths > 0 else "BEADGCF")[:abs(fifths)]
        changes = {}
        duration, previous = Fraction(0), None
        notes = bar.findall("note")
        require(notes and notes[-1].find("grace") is None, "缺少主音或装饰音未接到主音")
        for note in notes:
            pitch = note.find("pitch")
            grace = note.find("grace") is not None
            chord = note.find("chord") is not None
            value = Fraction(0) if grace else Fraction(int(note.findtext("duration", "0")), divisions)
            require(grace or value > 0, "缺少音符时值")
            if not grace and note.find('rest[@measure="yes"]') is None:
                written = LENGTHS.get(note.findtext("type"))
                require(written is not None, "缺少有效的音符时值类型")
                written = Fraction(written) * (2 - Fraction(1, 2 ** len(note.findall("dot"))))
                ratio = note.find("time-modification")
                if ratio is not None:
                    written *= Fraction(int(ratio.findtext("normal-notes")), int(ratio.findtext("actual-notes")))
                require(value == written, f"播放时值 {value} 和谱面时值 {written} 不一致")
            if chord:
                require(previous == value and pitch is not None, "双音必须与前一个主音同时开始、等长")
            else:
                previous = value if pitch is not None else None
                duration += value
            if pitch is None:
                require(note.find("rest") is not None, "缺少音高或休止符")
                rests += 1
                continue
            pitches += 1
            step = pitch.findtext("step")
            octave = int(pitch.findtext("octave"))
            alter = int(pitch.findtext("alter", "0"))
            require(step in "CDEFGAB" and 0 <= octave <= 9 and abs(alter) <= 2, "音高无效")
            accidental = note.findtext("accidental")
            if accidental:
                changes[step, octave] = {"natural": 0, "sharp": 1, "flat": -1, "double-sharp": 2,
                                         "flat-flat": -2}.get(accidental)
            expected = changes.get((step, octave), (1 if fifths > 0 else -1) if step in key else 0)
            key_pitch = step, octave, alter
            start = elapsed + duration - value
            stop = note.find('tie[@type="stop"]') is not None
            if stop:
                require(ties.pop(key_pitch, None) == start, f"{key_pitch} 延音线的起止音或时刻不符")
            if not stop or accidental:
                require(alter == expected, f"{step}{octave} 实际变音 {alter}，调号及临时记号要求 {expected}")
            if note.find('tie[@type="start"]') is not None:
                require(key_pitch not in ties, "重复延音线起点")
                ties[key_pitch] = start + value
            for slur in note.findall("notations/slur"):
                number = slur.get("number", "1")
                if slur.get("type") == "start":
                    require(number not in slurs, "重复连弓起点")
                    slurs.add(number)
                elif slur.get("type") == "stop":
                    require(number in slurs, "连弓缺少起点")
                    slurs.remove(number)
        require(duration == meter or (bar.get("implicit") == "yes" and 0 < duration < meter),
                f"合计 {duration} 个四分音符，拍号要求 {meter}")
        elapsed += duration
    if not pitches or ties or slurs or remaining_silence:
        raise ValueError("谱面为空或有未收尾的延音线、连弓线、多小节休止")
    rows = [len(p["cuts"]) - 1 for p in pages]
    if systems != rows:
        raise ValueError(f"电子谱分行 {systems} 与清图 {rows} 不一致")
    return f"{len(pages)} 页 / {sum(rows)} 行 / {len(measures)} 小节 / {pitches} 个音高 / {rests} 个休止"
