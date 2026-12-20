# TV 端乐谱与节拍器 / TV Sheet & Metronome

[中文](#中文) | [English](#english)

## 中文

TV 端用于大屏展示乐谱与节拍器，支持遥控器操作和手机扫码管理。

### 当前功能
- 列表页平铺显示 `static/scores` 下所有图片（不显示目录）
- 缩略图统一尺寸，支持焦点移动与进入预览
- 详情页可切换原版图片和电子谱，支持节拍或伴奏跟谱、反复记号和自动翻页
- 预览页节拍器显示（按当前乐谱的 BPM 与拍号）
- 列表页提供二维码，手机扫码进入管理台
- 手机管理台支持排序、上传并实时同步到大屏

### 与后台（manager）联动
TV 端建议读取后台公开接口，不走后台登录态。

- 曲库接口 `GET /api/works/external` 按页序返回原图、节拍、伴奏及 `scoreVersion`
- 电子谱接口 `GET /api/works/external/:key/score` 使用 `X-TV-Device-Token` 获取更新的 MusicXML
- 字段：`id`、`title`、`thumbUrl`、`bpm`、`beatNumerator`、`beatDenominator`、`uploadTime`、`updatedAt`
- 节拍写回：`PUT /api/sheets/external/:id/metronome`（请求头 `X-TV-Device-Token`，与 `.env` 中 `TV_DEVICE_SECRET` 一致）
- 调整节拍时写回后台并更新本地缓存；打开列表/预览时只刷新节拍元数据，不轮询

### 目录约定
将乐谱图片放在：
- `static/scores/*.jpg`
- `static/scores/<任意子目录>/*.jpg`

无需执行 `generate:sheets` 即可显示列表。

### 构建前预排电子谱

在 `tv` 目录执行 `npm ci` 和 `npm run generate:layouts`，再启动 HBuilderX 构建。脚本使用本机 Chrome，其他安装位置可通过 `TV_CHROME_PATH` 指定。曲谱、分屏或排版代码更新后，重新运行预排命令并重启构建。

构建自动打包版本匹配的预排结果。缺少预排文件或收到新版曲谱时，电视会在首次打开时排版并缓存结果。

### 启动方式（H5 联调）
1) 启动 uni-app H5 服务  
2) 另开终端启动控制服务：

```bash
npm install
npm run control:server
```

默认端口：`9091`

提供：
- `GET /events` + `POST /action`：SSE 管理通道（H5）

### 打包注意
静态资源在 `static/freesound.mp3`（节拍音效），属于 uni-app `static` 目录，发行 App 时会一并打入。

打包前建议：

```bash
cd tv
npm run assets:check
npm run sync:www
```

### 手机扫码管理
1) 打开大屏列表页，显示二维码与管理链接  
2) 手机扫码（或直接访问管理链接）  
3) 在手机管理台可：
- 上移/下移调整顺序（实时同步）
- 选择图片上传（实时追加）

说明：上传图片当前为会话级生效（无数据库持久化）。

### 遥控器 / 键盘
列表页：
- `上/下/左/右`：焦点移动
- `确认`：进入预览

详情页

- 按菜单键（键盘 M）打开设置，用左右键切换「原版图片 / 电子谱」。有多个伴奏时，在「跟谱方式」左右切换节拍器和各个伴奏版本。
- 电子谱按确定键播放、暂停或继续。左右翻屏，上下调节节拍器速度。播放到曲末停在最后一页。
- 在「选择起点」按确定，左右选音、上下换行，确定从选中音符起播。返回键退出选音或暂停播放，再按返回退出详情。
- 列表页按菜单键同步图片、伴奏及电子谱。构建时从同仓库的 `manager/scores` 和 `manager/web/score` 读取校订谱及排版库。旧后台和离线缓存通过曲目、源文件和页序匹配内置谱。
- 《新春乐》的两条伴奏使用录音时间标记。其他录音按页速和音频总时长估算，界面会提示。新增精确标记时，在 `src/data/scoreRecordings.js` 绑定谱面版本与录音文件，记录包含反复的四分音符位置和秒数。

## English

The TV app is designed for large-screen sheet display with metronome controls.  
It supports remote navigation and mobile QR management.

### Features
- Flat list of images under `static/scores` (no folder grouping)
- Uniform thumbnails with focus navigation and preview enter
- Left/right image switching in preview mode
- Metronome indicator in preview, using each sheet's BPM and time signature
- QR code on list page for mobile management
- Mobile management supports reorder/upload with real-time sync

### Integration with backend (manager)
Use public API without admin login state:

- Endpoint: `GET /api/sheets/external`
- Fields: `id`, `title`, `thumbUrl`, `bpm`, `beatNumerator`, `beatDenominator`, `uploadTime`
- Recommendation: render backend order and refresh periodically

### Folder Convention
Put score images in:
- `static/scores/*.jpg`
- `static/scores/<any-subfolder>/*.jpg`

No need to run `generate:sheets` for list rendering.

### H5 Dev Run
1) Start uni-app H5 dev service  
2) Start control server in another terminal:

```bash
npm run control:server
```

Default port: `9091`

### Mobile QR Management
1) Open TV list page and get QR + manage link  
2) Scan with mobile (or open the link directly)  
3) In mobile manager:
- Move up/down for reorder (real-time sync)
- Upload images (real-time append)

Note: upload effect is session-level only (not persisted in DB).

### Remote / Keyboard
List page:
- `Up/Down/Left/Right`: move focus
- `OK`: enter preview

Preview page

- Menu (keyboard M) opens settings. Select the photo or digital edition, then the metronome or an available backing track.
- OK plays or pauses score following. Left/right turns screens and up/down changes the click tempo.
- Select a starting note with left/right, change lines with up/down and confirm with OK. Back cancels selection, pauses playback or leaves the preview.
