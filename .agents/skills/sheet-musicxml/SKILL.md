---
name: sheet-musicxml
description: 在 sheetMusic 曲库中按曲名或 ID 读取线上单页、多页小提琴谱，校正照片、去铅笔和背页干扰，识别并逐行校订 MusicXML，将清图与可试听电子五线谱接入管理后台。适用于新曲转谱、整库批处理及既有电子谱纠错。
---

# 曲库照片转电子五线谱

从含 `manager/web/sheets.html` 的项目根目录运行。入口读取 `TV_API_HOST` 环境变量或根目录、`tv/` 的环境配置，只用曲库及原图的 GET 接口。按照曲库给出的页序处理。曲名仅用于查找，同名时按曲目 ID 和页 ID 消歧。

## 准备

```sh
skill=.agents/skills/sheet-musicxml/scripts
python3 -m venv .cache/score-import/venv
py=.cache/score-import/venv/bin/python
"$py" -m pip install -r "$skill/requirements.txt"
"$py" "$skill/library.py" list
```

已有可用环境时复用。识谱使用 Audiveris 的批处理模式。可通过 `--audiveris` 或 `AUDIVERIS` 指定可执行文件，脚本也会识别项目缓存中的 `Audiveris.app`。准备和校验可以独立运行。没有引擎或识别失败时，逐行放大清图手工转写。

## 处理一首或整库

以下以 `sheet-111` 为例。单页沿用 `sheet-N`，编组沿用 `work-N`。整库将 `--id sheet-111` 换为 `--all`。每首的中间文件在 `.cache/score-import/<ID>/`，重跑前检查已有校订稿。

1. **取谱和清图**。运行 `"$py" "$skill/library.py" prepare --id sheet-111`。查看各页 PNG 和缓存根目录同页号原照。检查日期、涂写、透印、装订阴影及斜行，保留所有指法、弓法、连线、谱号、升降还原号、附点和页内的第二段练习。局部修订后可用 `prepare --offline` 复用同一快照。详见 [清图参数](references/cleaning.md)。
2. **识别初稿**。运行 `"$py" "$skill/library.py" recognize --id sheet-111`。每页解包结果保存在 `omr/`，合并稿为 `draft.musicxml`。读取初稿与清图，逐行核对后写入同一目录的 `score.musicxml`。已有同源校订版时，将新的初稿与它逐音比对，保留经原照证实的校正。声部错拆、漏行、和弦错分时按原图重建对应小节。
3. **校谱**。用单声部 `score-partwise`，连续小节编号从 1 开始。行首写 `print new-system="yes"`，新页首小节用 `print new-page="yes"`。核对各页行数、调号和拍号变化、每小节总时值及临时记号在同小节同八度内的效力。实际音高写在 `pitch/alter`，原谱明示记号另写 `accidental`，同音的重复提示也保留。图片缺拍号时用曲库拍号和节奏交叉验证，可用 `time print-object="no"`。核对弓法、指法、表情、反复、装饰音和连弓。双音在后续音头加 `chord`，同音延长须同时写 `tie` 与 `tied`。多小节休止要补齐每小节的全小节休止符，并在首小节写 `measure-style/multiple-rest`。未解决的模糊位置按页、行、小节列出供人工检查。
4. **接入管理端**。运行 `"$py" "$skill/library.py" publish --id sheet-111`。脚本校验后将清图、页序、指纹及 XML 整套写入本地 `manager/scores/<ID>/`。运行 `"$py" "$skill/library.py" verify --all` 检查成品。曲目排序或改名后仍按 ID 匹配，原图路径或页序变化后重新处理。线上发布与 TV 集成为独立操作。
5. **回读与试听**。登录管理端的乐谱库，点击封面或「电子谱试听」，开启「逐行对照」。实际核对所有行的音高、临时记号、连线和标记。点击若干音符起播，试暂停、变速、反复、长休止跳过、双音和跨页高亮。音高或时值不符时修改校订稿后重做第 4 步；若仅浏览器显示异常则检查渲染。交付时列出已处理曲目和页数、待人工核对位置及可打开的后台入口。
