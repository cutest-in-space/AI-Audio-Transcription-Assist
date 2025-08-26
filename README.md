# 优化版手动音频分块与SRT字幕合并工具

这是针对原版 `manual_chunk_merge.py` 的完全优化重写版本，提供了更强大的功能和更好的用户体验。

## 🎨 Web前端界面 (新功能)

现在提供了现代化的Web前端界面，无需使用命令行即可操作！

### 🚀 快速启动Web界面

```bash
# 一键启动前后端服务
start-services.bat

# 然后在浏览器访问:
# http://localhost:3000
```

### 📱 Web界面功能
- 📁 **拖拽上传**: 直接拖拽音频文件到浏览器
- ⚙️ **可视化配置**: 图形界面调整所有参数
- 📊 **实时进度**: 实时显示处理进度和状态
- 📦 **一键下载**: 自动打包分块文件
- 🔄 **状态管理**: 智能检查SRT文件完整性

详细说明请参考: [FRONTEND_README.md](FRONTEND_README.md)

## 🚀 主要改进

### 1. **增强的错误处理**
- 完整的日志记录系统
- 详细的错误信息和建议
- 自动重试和容错机制

### 2. **配置管理**
- 支持配置文件和环境变量
- 保存和加载处理配置
- 灵活的参数调整

### 3. **性能优化**
- 可选的并行处理支持
- 进度条显示
- 智能内存管理

### 4. **增强的SRT处理**
- 更灵活的SRT文件匹配
- 更好的格式兼容性
- 详细的处理统计

### 5. **用户体验改进**
- 彩色终端输出
- 详细的操作指南
- 处理结果报告

## 📦 安装依赖

```bash
pip install -r requirements.txt
```

### 必需依赖
- `pydub`: 音频处理
- `faster-whisper`: VAD语音检测
- `tqdm`: 进度条显示 (可选)

## 🎯 基本用法

### 1. 分割音频文件

```bash
# 基本用法
python manual_chunk_merge_optimized.py split "长音频.wav"

# 指定输出目录
python manual_chunk_merge_optimized.py split "音频.mp3" -o "my_chunks"

# 自定义参数
python manual_chunk_merge_optimized.py split "音频.wav" \
    --max-duration 120 \
    --format ogg \
    --parallel \
    --workers 8
```

### 2. 合并SRT字幕

```bash
# 基本用法
python manual_chunk_merge_optimized.py merge "temp_audio_chunks_1234567890"

# 指定输出文件
python manual_chunk_merge_optimized.py merge "my_chunks" -o "final_subtitles.srt"
```

## ⚙️ 配置选项

### 命令行参数

#### 全局选项
- `-v, --verbose`: 详细日志输出
- `--config CONFIG`: 指定配置文件路径

#### split 命令
- `--max-duration SECONDS`: 最大块时长 (默认: 180秒)
- `--format {wav,mp3,ogg}`: 输出音频格式 (默认: wav)
- `--parallel`: 启用并行处理
- `--workers NUM`: 并行工作线程数 (默认: 4)

#### merge 命令
- `-o, --out FILE`: 输出SRT文件路径

### 环境变量配置

可以通过环境变量覆盖默认配置：

```bash
# 音频处理设置
export JPTR_AUDIO_TARGET_SR=16000      # 目标采样率
export JPTR_AUDIO_TARGET_CH=1          # 目标声道数
export JPTR_AUDIO_FORMAT=wav           # 音频格式
export JPTR_AUDIO_BITRATE=24k          # 音频比特率
export JPTR_AUDIO_GAIN_DB=0            # 音频增益

# 处理设置
export JPTR_MAX_CHUNK_SEC=180          # 最大块时长(秒)
export JPTR_MIN_SILENCE_MS=1000        # VAD静音阈值(毫秒)
export JPTR_ENABLE_PARALLEL=true       # 启用并行处理
export JPTR_MAX_WORKERS=4              # 最大工作线程数
```

### 配置文件

使用 JSON 配置文件 (参考 `config_template.json`):

```json
{
  "target_sr": 16000,
  "target_channels": 1,
  "audio_format": "wav",
  "audio_bitrate": "24k",
  "audio_gain_db": 0.0,
  "max_chunk_duration_s": 180,
  "min_silence_duration_ms": 1000,
  "enable_parallel": true,
  "max_workers": 4
}
```

## 📋 完整工作流程

### 第一步：分割音频

```bash
python manual_chunk_merge_optimized.py split "长音频文件.wav"
```

这会创建一个包含以下文件的目录：
```
temp_audio_chunks_1234567890/
├── manifest.json                    # 分块元数据
├── config.json                      # 使用的配置
├── README.txt                       # 操作指南
├── chunk_1_0-120000.wav            # 音频块1
├── chunk_2_120000-240000.wav       # 音频块2
└── ...
```

### 第二步：手动转录

为每个音频块创建SRT字幕文件：

1. 将 `chunk_1_0-120000.wav` 上传到 Web版Gemini
2. 要求输出标准SRT格式，时间从 `00:00,000` 开始
3. 保存为 `chunk_1_0-120000_gemini_norm.srt`

**支持的SRT文件命名格式：**
- `chunk_1_0-120000_gemini_norm.srt` (推荐)
- `chunk_1_0-120000_gemini.srt`
- `chunk_1_0-120000.srt`
- `chunk_1.srt`
- `1.srt`

### 第三步：合并SRT

```bash
python manual_chunk_merge_optimized.py merge "temp_audio_chunks_1234567890"
```

合并完成后会生成：
- `merged.srt`: 最终的完整字幕文件
- `merge_report.json`: 详细的处理报告

## 📊 输出文件说明

### 分割阶段输出

1. **manifest.json**: 包含所有分块的元数据信息
2. **config.json**: 保存使用的处理配置
3. **README.txt**: 详细的手动操作指南
4. **音频块文件**: 按配置格式导出的音频片段

### 合并阶段输出

1. **merged.srt**: 合并后的完整SRT字幕文件
2. **merge_report.json**: 包含处理统计和错误信息
3. **manual_chunk_merge.log**: 详细的操作日志

## 🔧 高级功能

### 并行处理

启用并行处理可以显著提高大文件的处理速度：

```bash
python manual_chunk_merge_optimized.py split "大文件.wav" --parallel --workers 8
```

### 自定义音频格式

支持多种音频输出格式：

```bash
# 输出为高效的OGG格式
python manual_chunk_merge_optimized.py split "音频.wav" --format ogg

# 输出为兼容性好的MP3格式
python manual_chunk_merge_optimized.py split "音频.wav" --format mp3
```

### 详细日志

获取详细的处理信息：

```bash
python manual_chunk_merge_optimized.py split "音频.wav" --verbose
```

## 🚨 故障排查

### 常见问题

1. **依赖缺失错误**
   ```bash
   pip install -r requirements.txt
   ```

2. **音频格式不支持**
   - 确保安装了 `ffmpeg`
   - 尝试转换为 WAV 格式

3. **VAD检测失败**
   - 检查音频文件是否包含有效语音
   - 调整 `min_silence_duration_ms` 参数

4. **SRT文件找不到**
   - 检查文件命名是否正确
   - 查看 `merge_report.json` 中的详细错误信息

### 调试技巧

1. 使用 `--verbose` 参数查看详细日志
2. 检查生成的 `manual_chunk_merge.log` 文件
3. 查看 `merge_report.json` 中的统计信息

## 📈 性能优化建议

1. **并行处理**: 对于大文件，启用并行处理
2. **音频格式**: OGG格式文件更小，处理更快
3. **块大小**: 较小的块便于处理，但会增加总块数
4. **硬件**: SSD存储和多核CPU有助于提高性能

## 🔗 与主项目集成

这个优化工具是 Japanese Transcription Tool 项目的重要补充：

- 作为自动转录失败时的备用方案
- 提供更精确的手动质量控制
- 支持特殊音频内容的处理
- 与主项目的质量控制机制配合使用

## 🧪 测试

本仓库保留了测试与调试脚本，便于验证功能：

- 单元/集成测试：`test_api.py`、`test_integration.py`、`test_tool.py`
- 调试脚本：`debug_srt_matching.py`、`verify.py`

运行示例（需已安装依赖）：

```bash
python -m pytest -q   # 如已配置 pytest

# 或按需单独运行
python test_api.py
python test_integration.py
python test_tool.py
```

注：若未使用 pytest，可直接以 `python <脚本名>` 的方式运行脚本。

## 📄 许可证

本工具基于原项目许可证，用于日语音频转录项目的优化和增强.

---

# English Guide — Manual Audio Chunking & SRT Merge (Optimized)

This is a fully optimized rewrite of the original `manual_chunk_merge.py`, delivering more features and a better UX. A modern web UI is included so you can operate without command line.

## 🎨 Web UI

### 🚀 Quick Start

```powershell
# Start both backend and frontend (Windows)
start-services.bat

# Then open in browser:
# http://localhost:3000
```

### 📱 Features
- 📁 Drag-and-drop upload
- ⚙️ Visual configuration
- 📊 Live progress and status
- 📦 One-click download
- 🔄 Integrity checks for SRT files

## 📦 Installation

```bash
pip install -r requirements.txt
```

Main dependencies: `pydub` (audio), `faster-whisper` (VAD), `tqdm` (progress, optional)

## 🎯 Basic Usage (CLI)

### 1) Split audio

```bash
python manual_chunk_merge_optimized.py split "audio.wav"
python manual_chunk_merge_optimized.py split "audio.mp3" -o "my_chunks"
python manual_chunk_merge_optimized.py split "audio.wav" \
  --max-duration 120 \
  --format ogg \
  --parallel \
  --workers 8
```

### 2) Merge SRT

```bash
python manual_chunk_merge_optimized.py merge "temp_audio_chunks_1234567890"
python manual_chunk_merge_optimized.py merge "my_chunks" -o "final_subtitles.srt"
```

## ⚙️ Config

- CLI options: `--max-duration`, `--format {wav,mp3,ogg}`, `--parallel`, `--workers`, etc.
- Env vars: see `config_template.json` comments or the Chinese section above.
- JSON config file: use fields such as `target_sr`, `min_silence_duration_ms`, `enable_parallel`, `max_workers`, etc.

## 📋 Workflow

1) Split audio to `temp_audio_chunks_*` directory (with `manifest.json`, `config.json`).
2) Manually transcribe each chunk and produce standard SRT files.
3) Merge all SRTs into `merged.srt` and get a verbose `merge_report.json`.

Supported SRT filenames include patterns like:
- `chunk_1_0-120000_gemini_norm.srt` (recommended)
- `chunk_1_0-120000_gemini.srt`, `chunk_1_0-120000.srt`, `chunk_1.srt`, `1.srt`

## 🔧 Advanced

- Parallel processing for large files: `--parallel --workers 8`
- Output format customization: `--format ogg|mp3|wav`
- Verbose logging: `--verbose` (check `manual_chunk_merge.log`)

## 🚨 Troubleshooting

- Ensure `ffmpeg` is installed for audio format support.
- Use `--verbose` and check `merge_report.json` for details.

## 📄 License

This tool adheres to the original project's license and is designed to enhance the Japanese transcription workflow.
## 📜 开源许可证

本项目采用 [MIT许可证](LICENSE)，允许自由使用、修改和分发代码。

## 🤝 如何贡献

我们欢迎任何形式的贡献！请按以下步骤参与：

1. **提交Issue**：报告bug或提出新功能建议
2. **提交Pull Request**：
   - Fork本仓库
   - 创建新分支 (`git checkout -b feature/your-feature`)
   - 提交更改 (`git commit -m 'Add some feature'`)
   - 推送到分支 (`git push origin feature/your-feature`)
   - 创建Pull Request

详细指南请查看 [CONTRIBUTING.md](CONTRIBUTING.md)

## ⚖️ 行为准则

参与本项目时请遵守 [贡献者公约](https://www.contributor-covenant.org/)。

## 🙏 致谢

感谢所有贡献者的努力！

> 提示：本README文档是开源准备的一部分，完整开源流程请参考项目文档