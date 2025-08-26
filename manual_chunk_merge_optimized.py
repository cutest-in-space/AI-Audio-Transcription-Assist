#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
优化版手动音频分块与SRT字幕合并工具

主要改进：
1. 更好的错误处理和日志记录
2. 配置文件支持
3. 进度条显示
4. 多种音频格式支持
5. 更灵活的SRT文件名匹配
6. 并行处理支持
7. 详细的统计信息
"""

import os
import re
import json
import time
import logging
from pathlib import Path
from types import SimpleNamespace
from typing import List, Dict, Optional, Tuple, Any
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
import argparse
import numpy as np

# 尝试导入可选依赖
try:
    from pydub import AudioSegment
    HAS_PYDUB = True
except ImportError:
    HAS_PYDUB = False
    AudioSegment = None  # type: ignore
    print("警告: pydub 未安装，某些音频处理功能将不可用")

try:
    from faster_whisper.vad import VadOptions, get_speech_timestamps
    from faster_whisper.audio import decode_audio
    from faster_whisper.utils import get_assets_path
    HAS_FASTER_WHISPER = True
except ImportError:
    HAS_FASTER_WHISPER = False
    VadOptions = None  # type: ignore
    get_speech_timestamps = None  # type: ignore
    decode_audio = None  # type: ignore
    get_assets_path = None  # type: ignore
    print("警告: faster-whisper 未安装，VAD功能将不可用")

# 可选: onnxruntime（用于GPU VAD）
try:
    import onnxruntime  # type: ignore
    HAS_ONNXRUNTIME = True
except ImportError:
    HAS_ONNXRUNTIME = False

try:
    from tqdm import tqdm as tqdm_lib
    HAS_TQDM = True
except ImportError:
    HAS_TQDM = False
    tqdm_lib = None  # type: ignore

# 配置日志
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler('manual_chunk_merge.log', encoding='utf-8'),
        logging.StreamHandler()
    ]
)
logger = logging.getLogger(__name__)


@dataclass
class ProcessingConfig:
    """处理配置类"""
    target_sr: int = 16000
    target_channels: int = 1
    audio_format: str = "wav"
    audio_bitrate: str = "24k"
    audio_gain_db: float = 0.0
    max_chunk_duration_s: int = 180
    min_silence_duration_ms: int = 1000
    enable_parallel: bool = True
    max_workers: int = 4

    @classmethod
    def from_env(cls) -> 'ProcessingConfig':
        """从环境变量创建配置"""
        return cls(
            target_sr=int(os.getenv("JPTR_AUDIO_TARGET_SR", "16000")),
            target_channels=int(os.getenv("JPTR_AUDIO_TARGET_CH", "1")),
            audio_format=os.getenv("JPTR_AUDIO_FORMAT", "wav").strip(),
            audio_bitrate=os.getenv("JPTR_AUDIO_BITRATE", "24k").strip(),
            audio_gain_db=float(os.getenv("JPTR_AUDIO_GAIN_DB", "0")),
            max_chunk_duration_s=int(os.getenv("JPTR_MAX_CHUNK_SEC", "180")),
            min_silence_duration_ms=int(os.getenv("JPTR_MIN_SILENCE_MS", "1000")),
            enable_parallel=os.getenv("JPTR_ENABLE_PARALLEL", "true").lower() == "true",
            max_workers=int(os.getenv("JPTR_MAX_WORKERS", "4"))
        )

    def save_to_file(self, path: Path):
        """保存配置到文件"""
        config_dict = {
            'target_sr': self.target_sr,
            'target_channels': self.target_channels,
            'audio_format': self.audio_format,
            'audio_bitrate': self.audio_bitrate,
            'audio_gain_db': self.audio_gain_db,
            'max_chunk_duration_s': self.max_chunk_duration_s,
            'min_silence_duration_ms': self.min_silence_duration_ms,
            'enable_parallel': self.enable_parallel,
            'max_workers': self.max_workers
        }
        path.write_text(json.dumps(config_dict, ensure_ascii=False, indent=2), encoding='utf-8')

    @classmethod
    def load_from_file(cls, path: Path) -> 'ProcessingConfig':
        """从文件加载配置"""
        config_dict = json.loads(path.read_text(encoding='utf-8'))
        return cls(**config_dict)


class ProgressBar:
    """进度条辅助类"""
    def __init__(self, total: int, desc: str = "处理中"):
        self.total = total
        self.desc = desc
        if HAS_TQDM and tqdm_lib is not None:
            self.pbar = tqdm_lib(total=total, desc=desc, unit="项")
        else:
            self.pbar = None
            self.current = 0

    def update(self, n: int = 1):
        if self.pbar:
            self.pbar.update(n)
        else:
            self.current += n
            percent = (self.current / self.total) * 100
            print(f"\r{self.desc}: {self.current}/{self.total} ({percent:.1f}%)", end="", flush=True)

    def close(self):
        if self.pbar:
            self.pbar.close()
        else:
            print()  # 换行


def ms_to_time_string(ms: int) -> str:
    """毫秒转SRT时间格式"""
    hours = ms // 3600000
    ms %= 3600000
    minutes = ms // 60000
    ms %= 60000
    seconds = ms // 1000
    milliseconds = ms % 1000
    return f"{hours:02d}:{minutes:02d}:{seconds:02d},{milliseconds:03d}"


def time_string_to_ms(time_str: str) -> int:
    """SRT时间格式转毫秒"""
    parts = time_str.split(":")
    if len(parts) == 2:
        h = 0
        m, s_ms = parts
    elif len(parts) == 3:
        h, m, s_ms = parts
    else:
        raise ValueError(f"无效的时间格式: {time_str}")
    
    s, ms = s_ms.split(",")
    return int(h) * 3600000 + int(m) * 60000 + int(s) * 1000 + int(ms)


def parse_and_normalize_srt(raw_text: str) -> str:
    """解析并规范化SRT文本"""
    if not raw_text:
        return ""
    
    time_line_re = re.compile(r"^((?:\d{2}:)?\d{2}:\d{2},\d{3})\s*-->\s*((?:\d{2}:)?\d{2}:\d{2},\d{3})\s*$")
    lines = [l.rstrip("\r") for l in raw_text.split("\n")]

    blocks = []
    i = 0
    
    while i < len(lines):
        m = time_line_re.match(lines[i].strip())
        if not m:
            i += 1
            continue
            
        start_ts, end_ts = m.groups()
        try:
            start_ms = time_string_to_ms(start_ts)
            end_ms = time_string_to_ms(end_ts)
        except ValueError as e:
            logger.warning(f"跳过无效时间行: {lines[i]} - {e}")
            i += 1
            continue
            
        i += 1
        text_buf = []
        
        while i < len(lines):
            line = lines[i]
            if not line.strip():
                i += 1
                break
            if time_line_re.match(line.strip()) or (line.strip().isdigit() and i+1 < len(lines) and time_line_re.match(lines[i+1].strip())):
                break
            text_buf.append(line)
            i += 1
            
        text = " ".join([t.strip() for t in text_buf if t.strip()]).strip()
        if not text:
            continue
            
        if end_ms < start_ms:
            logger.warning(f"修正无效时间段: {start_ms}-{end_ms}")
            end_ms = start_ms + 500
            
        blocks.append((start_ms, end_ms, text))

    # 构建输出
    out_lines = []
    for idx, (s_ms, e_ms, text) in enumerate(blocks, start=1):
        out_lines.append(str(idx))
        out_lines.append(f"{ms_to_time_string(s_ms)} --> {ms_to_time_string(e_ms)}")
        out_lines.append(text)
        out_lines.append("")
        
    return "\n".join(out_lines).strip()


def parse_srt_blocks(srt_content: str) -> List[Dict]:
    """解析SRT内容为块列表"""
    if not srt_content:
        return []
        
    time_re = re.compile(r"(?:(\d{2}):)?(\d{2}):(\d{2}),(\d{3})\s*-->\s*(?:(\d{2}):)?(\d{2}):(\d{2}),(\d{3})")

    def to_ms(h_opt, m, s, ms):
        h = int(h_opt) if h_opt is not None else 0
        return h * 3600000 + int(m) * 60000 + int(s) * 1000 + int(ms)

    lines = [l.rstrip("\r") for l in srt_content.split("\n")]
    i, n = 0, len(lines)
    blocks = []
    
    while i < n:
        # 跳过空行
        while i < n and not lines[i].strip():
            i += 1
        if i >= n:
            break
            
        # 跳过序号行
        if i < n and lines[i].strip().isdigit():
            i += 1
            
        # 跳过空行
        while i < n and not lines[i].strip():
            i += 1
        if i >= n:
            break
            
        # 查找时间行
        m = time_re.search(lines[i])
        if not m:
            i += 1
            continue
            
        s_ms = to_ms(*m.groups()[:4])
        e_ms = to_ms(*m.groups()[4:])
        i += 1
        
        # 收集正文行
        text_buf = []
        while i < n and lines[i].strip():
            # 停止条件：遇到下一个时间行或序号行
            if time_re.search(lines[i]):
                break
            if lines[i].strip().isdigit() and (i + 1) < n and time_re.search(lines[i + 1]):
                break
            text_buf.append(lines[i])
            i += 1
            
        text = " ".join([t.strip() for t in text_buf if t.strip()]).strip()
        if text:
            if e_ms < s_ms:
                e_ms = s_ms + 500
            blocks.append({"start_ms": s_ms, "end_ms": e_ms, "text": text})
            
        # 跳过空行
        while i < n and not lines[i].strip():
            i += 1
            
    return sorted(blocks, key=lambda b: (b["start_ms"], b["end_ms"]))


def build_srt_from_blocks(blocks: List[Dict]) -> str:
    """从块列表构建SRT内容"""
    out = []
    for idx, b in enumerate(sorted(blocks, key=lambda x: (x['start_ms'], x['end_ms'])), start=1):
        out.append(str(idx))
        out.append(f"{ms_to_time_string(b['start_ms'])} --> {ms_to_time_string(b['end_ms'])}")
        out.append(b['text'])
        out.append("")
    return "\n".join(out).strip()


def find_speech_chunks(audio_path: str, config: ProcessingConfig) -> List[SimpleNamespace]:
    """查找语音块"""
    if not HAS_FASTER_WHISPER or decode_audio is None or VadOptions is None or get_speech_timestamps is None:
        raise RuntimeError("faster-whisper 未安装，无法执行VAD检测")
        
    logger.info(f"开始VAD检测: {audio_path}")
    audio_for_vad = decode_audio(audio_path, sampling_rate=16000)
    
    # 处理decode_audio的返回值类型问题
    if isinstance(audio_for_vad, tuple):
        audio_for_vad = audio_for_vad[0]  # 取第一个元素
    
    vad_options = VadOptions(min_silence_duration_ms=config.min_silence_duration_ms)

    # 基于环境变量选择VAD后端: JPTR_VAD_PROVIDER=cuda|cpu （默认cpu）
    vad_provider = os.getenv("JPTR_VAD_PROVIDER", "cpu").strip().lower()
    use_gpu_vad = vad_provider in ("cuda", "gpu")

    if use_gpu_vad:
        try:
            ts_list = gpu_get_speech_timestamps(audio_for_vad, vad_options, sampling_rate=16000)
            logger.info("使用 GPU VAD 成功（onnxruntime CUDAExecutionProvider）")
        except Exception as e:
            logger.warning(f"GPU VAD 失败，回退到 CPU: {e}")
            ts_list = get_speech_timestamps(audio_for_vad, vad_options)
    else:
        ts_list = get_speech_timestamps(audio_for_vad, vad_options)
    
    speech_chunks = [SimpleNamespace(start=ts['start'] / 16000, end=ts['end'] / 16000) for ts in ts_list]
    logger.info(f"VAD检测完成: 发现 {len(speech_chunks)} 个语音片段")
    
    return speech_chunks


# ========================= GPU VAD 实现（基于 faster-whisper/silero VAD 逻辑） =========================
def get_gpu_vad_model():
    """返回启用CUDA Provider的 Silero VAD 模型，若不可用抛出异常。

    依赖：onnxruntime-gpu 安装且 GPU 可用。
    """
    if not HAS_ONNXRUNTIME:
        raise RuntimeError("onnxruntime 未安装。请先安装 onnxruntime-gpu 以启用 GPU VAD。")
    if get_assets_path is None:
        raise RuntimeError("缺少 faster_whisper.utils.get_assets_path，无法定位 VAD 资产文件。")

    # 导入 onnxruntime（在此处确保可用）
    import onnxruntime

    encoder_path = os.path.join(get_assets_path(), "silero_encoder_v5.onnx")
    decoder_path = os.path.join(get_assets_path(), "silero_decoder_v5.onnx")

    # 优先 CUDA，其次 CPU 兜底
    providers = ["CUDAExecutionProvider", "CPUExecutionProvider"]

    opts = onnxruntime.SessionOptions()
    opts.inter_op_num_threads = 1
    opts.intra_op_num_threads = 1
    opts.enable_cpu_mem_arena = False
    opts.log_severity_level = 4

    try:
        encoder_sess = onnxruntime.InferenceSession(encoder_path, providers=providers, sess_options=opts)
        decoder_sess = onnxruntime.InferenceSession(decoder_path, providers=providers, sess_options=opts)
    except Exception as e:
        raise RuntimeError(f"创建 ONNX Runtime 会话失败: {e}")

    class _GpuSileroVADModel:
        def __init__(self, enc, dec):
            self.encoder_session = enc
            self.decoder_session = dec

        def __call__(self, audio: np.ndarray, num_samples: int = 512, context_size_samples: int = 64):
            assert audio.ndim == 2, "Input should be a 2D array with size (batch_size, num_samples)"
            assert audio.shape[1] % num_samples == 0, "Input size should be a multiple of num_samples"

            batch_size = audio.shape[0]
            state = np.zeros((2, batch_size, 128), dtype="float32")
            context = np.zeros((batch_size, context_size_samples), dtype="float32")

            batched_audio = audio.reshape(batch_size, -1, num_samples)
            context = batched_audio[..., -context_size_samples:]
            context[:, -1] = 0
            context = np.roll(context, 1, 1)
            batched_audio = np.concatenate([context, batched_audio], 2)
            batched_audio = batched_audio.reshape(-1, num_samples + context_size_samples)

            encoder_batch_size = 10000
            num_segments = batched_audio.shape[0]
            encoder_outputs = []
            for i in range(0, num_segments, encoder_batch_size):
                encoder_output = self.encoder_session.run(None, {"input": batched_audio[i : i + encoder_batch_size]})[0]
                encoder_outputs.append(encoder_output)

            encoder_output = np.concatenate(encoder_outputs, axis=0)
            encoder_output = encoder_output.reshape(batch_size, -1, 128)

            decoder_outputs = []
            for window in np.split(encoder_output, encoder_output.shape[1], axis=1):
                out, state = self.decoder_session.run(None, {"input": window.squeeze(1), "state": state})
                decoder_outputs.append(out)

            out = np.stack(decoder_outputs, axis=1).squeeze(-1)
            return out

    return _GpuSileroVADModel(encoder_sess, decoder_sess)


def gpu_get_speech_timestamps(
    audio: np.ndarray,
    vad_options: Optional[Any] = None,
    sampling_rate: int = 16000,
    **kwargs,
) -> List[dict]:
    """基于 Silero VAD 的 GPU 版 get_speech_timestamps（与 faster-whisper 接口一致）。"""
    if vad_options is None:
        # 向后兼容 kwargs
        if VadOptions is None:
            raise RuntimeError("VadOptions 不可用")
        vad_options = VadOptions(**kwargs)

    # 现在 vad_options 绝对不为 None
    assert vad_options is not None
    
    threshold = vad_options.threshold
    neg_threshold = vad_options.neg_threshold
    min_speech_duration_ms = vad_options.min_speech_duration_ms
    max_speech_duration_s = vad_options.max_speech_duration_s
    min_silence_duration_ms = vad_options.min_silence_duration_ms
    window_size_samples = 512
    speech_pad_ms = vad_options.speech_pad_ms
    min_speech_samples = sampling_rate * min_speech_duration_ms / 1000
    speech_pad_samples = sampling_rate * speech_pad_ms / 1000
    max_speech_samples = (
        sampling_rate * max_speech_duration_s
        - window_size_samples
        - 2 * speech_pad_samples
    )
    min_silence_samples = sampling_rate * min_silence_duration_ms / 1000
    min_silence_samples_at_max_speech = sampling_rate * 98 / 1000

    audio_length_samples = len(audio)

    model = get_gpu_vad_model()

    padded_audio = np.pad(audio, (0, window_size_samples - audio.shape[0] % window_size_samples))
    speech_probs = model(padded_audio.reshape(1, -1)).squeeze(0)

    triggered = False
    speeches = []
    current_speech = {}
    if neg_threshold is None:
        neg_threshold = max(threshold - 0.15, 0.01)

    # 允许短静音的结束候选
    temp_end = 0
    # 达到最大段长后的切分辅助
    prev_end = next_start = 0

    for i, speech_prob in enumerate(speech_probs):
        if (speech_prob >= threshold) and temp_end:
            temp_end = 0
            if next_start < prev_end:
                next_start = window_size_samples * i

        if (speech_prob >= threshold) and not triggered:
            triggered = True
            current_speech["start"] = window_size_samples * i
            continue

        if triggered and (window_size_samples * i) - current_speech["start"] > max_speech_samples:
            if prev_end:
                current_speech["end"] = prev_end
                speeches.append(current_speech)
                current_speech = {}
                if next_start < prev_end:
                    current_speech["start"] = next_start
                prev_end = next_start = temp_end = 0
            else:
                current_speech["end"] = window_size_samples * i
                speeches.append(current_speech)
                current_speech = {}
                prev_end = next_start = temp_end = 0
                triggered = False
                continue

        if (speech_prob < neg_threshold) and triggered:
            if not temp_end:
                temp_end = window_size_samples * i
            # 避免在极短静音处切分
            if (window_size_samples * i) - temp_end > min_silence_samples_at_max_speech:
                prev_end = temp_end
            if (window_size_samples * i) - temp_end < min_silence_samples:
                continue
            else:
                current_speech["end"] = temp_end
                if (current_speech["end"] - current_speech["start"]) > min_speech_samples:
                    speeches.append(current_speech)
                current_speech = {}
                prev_end = next_start = temp_end = 0
                triggered = False
                continue

    if current_speech and (audio_length_samples - current_speech["start"]) > min_speech_samples:
        current_speech["end"] = audio_length_samples
        speeches.append(current_speech)

    # 边界微调（同 faster-whisper 行为）
    for i, speech in enumerate(speeches):
        if i == 0:
            speech["start"] = int(max(0, speech["start"] - speech_pad_samples))
        if i != len(speeches) - 1:
            silence_duration = speeches[i + 1]["start"] - speech["end"]
            if silence_duration < 2 * speech_pad_samples:
                speech["end"] += int(silence_duration // 2)
                speeches[i + 1]["start"] = int(max(0, speeches[i + 1]["start"] - silence_duration // 2))
            else:
                speech["end"] = int(min(audio_length_samples, speech["end"] + speech_pad_samples))
                speeches[i + 1]["start"] = int(max(0, speeches[i + 1]["start"] - speech_pad_samples))
        else:
            speech["end"] = int(min(audio_length_samples, speech["end"] + speech_pad_samples))

    return speeches


def group_segments_to_chunks(speech_segments: List[SimpleNamespace], max_duration_s: int) -> List[List[SimpleNamespace]]:
    """将语音片段分组为块"""
    groups: List[List[SimpleNamespace]] = []
    cur: List[SimpleNamespace] = []
    
    for seg in speech_segments:
        if not cur:
            cur.append(seg)
            continue
            
        chunk_start = cur[0].start
        potential = seg.end - chunk_start
        
        if potential > max_duration_s:
            groups.append(cur)
            cur = [seg]
        else:
            cur.append(seg)
            
    if cur:
        groups.append(cur)
        
    return groups


def export_chunk_audio(full_audio: Any, start_ms: int, end_ms: int, out_path: Path, config: ProcessingConfig):
    """导出音频块"""
    if not HAS_PYDUB or AudioSegment is None:
        raise RuntimeError("pydub 未安装，无法导出音频")
        
    chunk_audio = full_audio[start_ms:end_ms]
    chunk_audio = chunk_audio.set_frame_rate(config.target_sr).set_channels(config.target_channels)
    
    # 应用增益
    if config.audio_gain_db != 0:
        try:
            chunk_audio = chunk_audio.apply_gain(config.audio_gain_db)
        except Exception as e:
            logger.warning(f"增益应用失败: {e}")
    
    ext = out_path.suffix.lower().lstrip('.')
    
    try:
        if ext == 'ogg':
            chunk_audio.export(out_path, format='ogg', codec='libopus', 
                             bitrate=config.audio_bitrate, parameters=['-vbr', 'on'])
        elif ext == 'mp3':
            chunk_audio.export(out_path, format='mp3', bitrate=config.audio_bitrate)
        else:
            chunk_audio.export(out_path, format='wav')
        logger.debug(f"音频块导出成功: {out_path}")
    except Exception as e:
        logger.error(f"音频块导出失败 {out_path}: {e}")
        raise


def write_instructions(dir_path: Path, chunks_info: List[Dict], config: ProcessingConfig):
    """写入操作指南"""
    lines = [
        "=== 手动SRT工作流程指南 ===",
        "",
        "🎯 目标: 为每个音频块创建SRT字幕文件",
        "",
        "📋 步骤:",
        "1) 将每个音频块上传到Web版Gemini（或其他ASR工具）",
        "2) 要求输出标准SRT格式，时间从00:00,000开始",
        "3) 保存SRT文件，推荐命名格式:",
        "   chunk_{idx}_{start}-{end}_gemini_norm.srt",
        "   （也可以使用任何包含块信息的.srt文件名）",
        "4) 运行合并命令将所有SRT合并为完整字幕",
        "",
        "🔧 合并命令:",
        f"python manual_chunk_merge_optimized.py merge \"{dir_path.name}\"",
        "",
        "📊 分块信息:",
        f"- 总块数: {len(chunks_info)}",
        f"- 最大块时长: {config.max_chunk_duration_s}秒",
        f"- 音频格式: {config.audio_format}",
        "",
        "📁 块详情:",
    ]
    
    for c in chunks_info:
        duration_s = (c['end_ms'] - c['start_ms']) / 1000
        lines.append(f"- chunk_{c['idx']}: {ms_to_time_string(c['start_ms'])} -> {ms_to_time_string(c['end_ms'])} "
                    f"(时长: {duration_s:.1f}s, 文件: {Path(c['file']).name})")
    
    lines.extend([
        "",
        "💡 提示:",
        "- 如果某个块转录失败，可以跳过，工具会在合并时给出警告",
        "- 支持多种SRT文件命名方式，工具会自动匹配",
        "- 合并后会生成详细的处理报告",
        "",
        f"⚙️ 处理配置: (保存在 config.json)",
        f"- 采样率: {config.target_sr}Hz",
        f"- 声道: {config.target_channels}",
        f"- 比特率: {config.audio_bitrate}",
        f"- VAD静音阈值: {config.min_silence_duration_ms}ms"
    ])
    
    (dir_path / "README.txt").write_text("\n".join(lines), encoding='utf-8')
    logger.info(f"操作指南已保存: {dir_path / 'README.txt'}")


def cmd_split(audio_file: str, out_dir: Optional[str] = None, config: Optional[ProcessingConfig] = None) -> Path:
    """分割音频命令"""
    if config is None:
        config = ProcessingConfig.from_env()
    
    src = Path(audio_file)
    if not src.exists():
        raise FileNotFoundError(f"音频文件不存在: {src}")
    
    logger.info(f"开始处理音频文件: {src}")
    
    # 查找语音块
    speech = find_speech_chunks(str(src), config)
    if not speech:
        raise RuntimeError("VAD未检测到任何语音片段")
    
    # 分组为块
    groups = group_segments_to_chunks(speech, config.max_chunk_duration_s)
    
    # 创建输出目录
    if out_dir:
        temp_dir = Path(out_dir)
    else:
        temp_dir = Path(f"temp_audio_chunks_{int(time.time())}")
    temp_dir.mkdir(parents=True, exist_ok=True)
    
    logger.info(f"输出目录: {temp_dir}")
    
    # 加载音频
    if not HAS_PYDUB or AudioSegment is None:
        raise RuntimeError("pydub 未安装，无法处理音频")
    
    logger.info("加载音频文件...")
    full_audio = AudioSegment.from_file(src)
    
    # 确定音频格式
    ext = config.audio_format if config.audio_format in ['ogg', 'mp3', 'wav'] else 'wav'
    
    # 创建清单
    manifest: Dict = {
        "source": str(src),  # 保持向后兼容
        "source_file": src.name,  # 前端使用的字段
        "source_path": str(src),  # 完整路径
        "created_at": int(time.time()),
        "project_name": src.stem,  # 项目名称（不含扩展名）
        "config": {
            "target_sr": config.target_sr,
            "target_channels": config.target_channels,
            "audio_format": config.audio_format,
            "max_chunk_duration_s": config.max_chunk_duration_s,
            "min_silence_duration_ms": config.min_silence_duration_ms
        },
        "chunks": [],
        "statistics": {
            "total_chunks": len(groups),
            "total_duration_ms": len(full_audio),
            "speech_segments": len(speech)
        }
    }
    
    total = len(groups)
    logger.info(f"开始导出 {total} 个音频块")
    
    # 导出音频块
    progress = ProgressBar(total, "导出音频块")
    
    def export_single_chunk(args):
        idx, group = args
        start_ms = int(group[0].start * 1000)
        end_ms = int(group[-1].end * 1000)
        out_path = temp_dir / f"chunk_{idx}_{start_ms}-{end_ms}.{ext}"
        
        try:
            export_chunk_audio(full_audio, start_ms, end_ms, out_path, config)
            return {
                "idx": idx,
                "start_ms": start_ms,
                "end_ms": end_ms,
                "duration_ms": end_ms - start_ms,
                "file": str(out_path),
                "expected_srt": str(out_path.with_name(out_path.stem + "_gemini_norm.srt")),
                "status": "success"
            }
        except Exception as e:
            logger.error(f"导出块 {idx} 失败: {e}")
            return {
                "idx": idx,
                "start_ms": start_ms,
                "end_ms": end_ms,
                "file": str(out_path),
                "status": "failed",
                "error": str(e)
            }
    
    # 并行或串行处理
    if config.enable_parallel and config.max_workers > 1:
        with ThreadPoolExecutor(max_workers=config.max_workers) as executor:
            chunk_args = [(idx, group) for idx, group in enumerate(groups, start=1)]
            futures = {executor.submit(export_single_chunk, args): args for args in chunk_args}
            
            for future in as_completed(futures):
                result = future.result()
                manifest["chunks"].append(result)
                progress.update()
                if result["status"] == "success":
                    logger.debug(f"块 {result['idx']} 导出完成")
                else:
                    logger.error(f"块 {result['idx']} 导出失败: {result.get('error', '未知错误')}")
    else:
        for idx, group in enumerate(groups, start=1):
            result = export_single_chunk((idx, group))
            manifest["chunks"].append(result)
            progress.update()
    
    progress.close()
    
    # 按索引排序
    manifest["chunks"].sort(key=lambda x: x["idx"])
    
    # 保存文件
    (temp_dir / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    config.save_to_file(temp_dir / "config.json")
    
    # 计算统计信息
    success_count = sum(1 for c in manifest["chunks"] if c["status"] == "success")
    total_duration_s = sum(c.get("duration_ms", 0) for c in manifest["chunks"]) / 1000
    
    # 创建专门的项目元数据文件
    project_metadata = {
        "project_id": temp_dir.name,
        "source_file": src.name,
        "source_path": str(src),
        "project_name": src.stem,
        "created_at": int(time.time()),
        "created_at_formatted": time.strftime('%Y-%m-%d %H:%M:%S', time.localtime()),
        "output_directory": str(temp_dir),
        "total_chunks": len(manifest["chunks"]),
        "success_chunks": success_count,
        "total_duration_seconds": total_duration_s,
        "status": "split_completed",
        "version": "1.0"
    }
    
    (temp_dir / "project_metadata.json").write_text(json.dumps(project_metadata, ensure_ascii=False, indent=2), encoding='utf-8')
    
    # 为每个成功的音频块创建空白的SRT文件
    for chunk in manifest["chunks"]:
        if chunk.get("status") == "success":
            try:
                audio_file_path = Path(chunk["file"])
                srt_filename = audio_file_path.stem + ".srt"
                srt_path = temp_dir / srt_filename
                
                # 创建空白的SRT文件（包含基本的时间轴结构）
                duration_ms = chunk.get("duration_ms", 0)
                duration_s = duration_ms // 1000
                
                # 创建空的SRT文件
                srt_template = ""
                
                # 只有当SRT文件不存在时才创建
                if not srt_path.exists():
                    srt_path.write_text(srt_template, encoding='utf-8')
                    logger.info(f"已创建空白SRT模板: {srt_path}")
                    
            except Exception as e:
                logger.warning(f"创建音频块 {chunk['idx']} 的SRT模板失败: {e}")
    
    write_instructions(temp_dir, manifest["chunks"], config)
    
    logger.info(f"✅ 分割完成:")
    logger.info(f"   - 成功: {success_count}/{total} 块")
    logger.info(f"   - 总时长: {total_duration_s:.1f}秒")
    logger.info(f"   - 输出目录: {temp_dir}")
    
    print(f"\n🎯 下一步: 请为每个音频块创建SRT字幕文件")
    print(f"📁 工作目录: {temp_dir}")
    print(f"📖 详细说明: {temp_dir / 'README.txt'}")
    
    return temp_dir


def load_text(p: Path) -> str:
    """安全加载文本文件"""
    try:
        return p.read_text(encoding='utf-8')
    except UnicodeDecodeError:
        logger.warning(f"UTF-8解码失败，尝试其他编码: {p}")
        try:
            return p.read_text(encoding='gbk')
        except UnicodeDecodeError:
            return p.read_text(encoding='utf-8', errors='replace')


def find_chunk_srt(chunk_rec: Dict, search_dir: Path) -> Optional[Path]:
    """查找块对应的SRT文件"""
    base = Path(chunk_rec['file'])
    
    # 候选文件名列表
    candidates = [
        # 首选: 标准命名
        base.with_name(base.stem + "_gemini_norm.srt"),
        base.with_name(base.stem + "_gemini.srt"),
        base.with_name(base.stem + ".srt"),
        # 备选: 简化命名
        search_dir / f"chunk_{chunk_rec['idx']}.srt",
        search_dir / f"{chunk_rec['idx']}.srt"
    ]
    
    # 检查精确匹配
    for cand in candidates:
        if cand.exists():
            logger.debug(f"找到SRT文件: {cand}")
            return cand
    
    # 模糊匹配: 更严格的匹配逻辑，避免重复使用
    idx = chunk_rec.get('idx')
    if idx is not None:
        # 按索引进行更精确的匹配，避免一个SRT文件被多个块重复使用
        patterns = [
            f"chunk_{idx}_*",  # chunk_1_xxx 格式
            f"*chunk_{idx}_*", # xxx_chunk_1_xxx 格式
        ]
        
        for pattern in patterns:
            matches = list(search_dir.glob(f"{pattern}.srt"))
            if matches:
                # 优先选择文件名中包含更多块信息的文件
                best_match = matches[0]  # 选择第一个匹配的文件
                logger.debug(f"索引匹配找到SRT: {best_match}")
                return best_match
    
    return None


def cmd_merge(chunks_dir: str, out_file: Optional[str] = None, config: Optional[ProcessingConfig] = None) -> Path:
    """合并SRT命令"""
    d = Path(chunks_dir)
    if not d.exists():
        raise FileNotFoundError(f"目录不存在: {d}")
    
    manifest_path = d / "manifest.json"
    if not manifest_path.exists():
        raise FileNotFoundError(f"manifest.json 不存在于 {d}")
    
    logger.info(f"开始合并SRT文件: {d}")
    
    # 加载清单
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    chunks: List[Dict] = manifest.get("chunks", [])
    
    if not chunks:
        raise RuntimeError("清单中没有块信息")
    
    # 加载配置
    config_path = d / "config.json"
    if config_path.exists() and config is None:
        try:
            config = ProcessingConfig.load_from_file(config_path)
            logger.info("已加载保存的配置")
        except Exception as e:
            logger.warning(f"加载配置失败，使用默认配置: {e}")
            config = ProcessingConfig.from_env()
    elif config is None:
        config = ProcessingConfig.from_env()
    
    all_blocks = []
    missing = []
    processing_stats = {
        "total_chunks": len(chunks),
        "processed_chunks": 0,
        "missing_chunks": 0,
        "total_subtitles": 0,
        "processing_errors": []
    }
    
    # 进度条
    progress = ProgressBar(len(chunks), "合并SRT")
    
    for c in chunks:
        srt_path = find_chunk_srt(c, d)
        
        if not srt_path:
            missing.append(c)
            processing_stats["missing_chunks"] += 1
            logger.warning(f"❌ 块 {c['idx']} 缺少SRT文件: {Path(c['file']).name}")
            progress.update()
            continue
        
        try:
            # 加载和解析SRT
            raw = load_text(srt_path)
            if not raw.strip():
                logger.warning(f"⚠️  块 {c['idx']} SRT文件为空: {srt_path.name}")
                progress.update()
                continue
            
            norm = parse_and_normalize_srt(raw)
            blocks = parse_srt_blocks(norm)
            
            if not blocks:
                logger.warning(f"⚠️  块 {c['idx']} 没有有效字幕: {srt_path.name}")
                progress.update()
                continue
            
            # 调整时间偏移
            offset = int(c['start_ms'])
            for b in blocks:
                b['start_ms'] += offset
                b['end_ms'] += offset
            
            all_blocks.extend(blocks)
            processing_stats["processed_chunks"] += 1
            processing_stats["total_subtitles"] += len(blocks)
            
            logger.info(f"✅ 块 {c['idx']}: {len(blocks)} 条字幕 <- {srt_path.name}")
            
        except Exception as e:
            error_msg = f"块 {c['idx']} 处理失败: {e}"
            logger.error(error_msg)
            processing_stats["processing_errors"].append(error_msg)
        
        progress.update()
    
    progress.close()
    
    if not all_blocks:
        raise RuntimeError("没有找到任何有效的字幕内容")
    
    # 排序并合并
    all_blocks.sort(key=lambda b: (b['start_ms'], b['end_ms']))
    merged = build_srt_from_blocks(all_blocks)
    
    # 确定输出文件
    if out_file:
        out_path = Path(out_file)
    else:
        out_path = d / "merged.srt"
    
    # 保存结果
    out_path.write_text(merged, encoding='utf-8')
    
    # 生成处理报告
    report = {
        "merge_time": int(time.time()),
        "source_directory": str(d),
        "output_file": str(out_path),
        "statistics": processing_stats,
        "missing_chunks": missing,
        "config_used": {
            "max_chunk_duration_s": config.max_chunk_duration_s,
            "min_silence_duration_ms": config.min_silence_duration_ms
        }
    }
    
    (d / "merge_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    
    # 输出统计信息
    logger.info(f"\n🎉 合并完成!")
    logger.info(f"📊 统计信息:")
    logger.info(f"   - 总块数: {processing_stats['total_chunks']}")
    logger.info(f"   - 成功处理: {processing_stats['processed_chunks']}")
    logger.info(f"   - 缺失块数: {processing_stats['missing_chunks']}")
    logger.info(f"   - 总字幕数: {processing_stats['total_subtitles']}")
    logger.info(f"   - 输出文件: {out_path}")
    
    if missing:
        logger.warning(f"\n⚠️  {len(missing)} 个块缺少SRT文件:")
        for m in missing[:5]:  # 只显示前5个
            logger.warning(f"   - 块 {m['idx']}: {Path(m['file']).name}")
        if len(missing) > 5:
            logger.warning(f"   - ... 还有 {len(missing) - 5} 个")
        logger.warning(f"   提示: 创建这些SRT文件后可重新运行合并")
    
    if processing_stats["processing_errors"]:
        logger.error(f"\n❌ 处理错误:")
        for error in processing_stats["processing_errors"][:3]:
            logger.error(f"   - {error}")
    
    print(f"\n📋 详细报告: {d / 'merge_report.json'}")
    
    return out_path


def main():
    """主函数"""
    parser = argparse.ArgumentParser(
        description="优化版手动音频分块与SRT字幕合并工具",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""`
示例用法:
  分割音频:
    python manual_chunk_merge_optimized.py split "长音频.wav"
    python manual_chunk_merge_optimized.py split "音频.mp3" -o "my_chunks"
  
  合并SRT:
    python manual_chunk_merge_optimized.py merge "temp_audio_chunks_1234567890"
    python manual_chunk_merge_optimized.py merge "my_chunks" -o "final.srt"
  
  配置选项 (环境变量):
    JPTR_AUDIO_TARGET_SR=16000      # 目标采样率
    JPTR_MAX_CHUNK_SEC=180          # 最大块时长(秒)
    JPTR_ENABLE_PARALLEL=true       # 启用并行处理
    JPTR_MAX_WORKERS=4              # 最大并行数
        """
    )
    
    # 全局选项
    parser.add_argument('-v', '--verbose', action='store_true', help='详细日志输出')
    parser.add_argument('--config', type=str, help='配置文件路径')
    
    sub = parser.add_subparsers(dest='cmd', required=True, help='可用命令')
    
    # split 命令
    p_split = sub.add_parser('split', help='分割音频文件为块')
    p_split.add_argument('audio', help='源音频/视频文件路径')
    p_split.add_argument('-o', '--out-dir', help='输出目录 (默认: temp_audio_chunks_<时间戳>)')
    p_split.add_argument('--max-duration', type=int, default=180, help='最大块时长(秒) (默认: 180)')
    p_split.add_argument('--min-silence', type=int, help='最小静音时长(毫秒) VAD参数 (默认: 1000)')
    p_split.add_argument('--format', choices=['wav', 'mp3', 'ogg'], default='wav', help='输出音频格式 (默认: wav)')
    p_split.add_argument('--parallel', action='store_true', help='启用并行处理')
    p_split.add_argument('--workers', type=int, default=4, help='并行工作线程数 (默认: 4)')
    
    # merge 命令
    p_merge = sub.add_parser('merge', help='合并块SRT为完整字幕')
    p_merge.add_argument('chunks_dir', help='分块目录 (包含manifest.json)')
    p_merge.add_argument('-o', '--out', help='输出SRT文件路径 (默认: merged.srt)')
    
    args = parser.parse_args()
    
    # 设置日志级别
    if args.verbose:
        logging.getLogger().setLevel(logging.DEBUG)
    
    # 强制UTF-8输出
    try:
        import sys
        if hasattr(sys.stdout, 'reconfigure'):
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # type: ignore
        if hasattr(sys.stderr, 'reconfigure'):
            sys.stderr.reconfigure(encoding="utf-8", errors="replace")  # type: ignore
    except Exception:
        pass
    
    try:
        # 加载配置
        config = ProcessingConfig.from_env()
        if hasattr(args, 'config') and args.config:
            config = ProcessingConfig.load_from_file(Path(args.config))
        
        if args.cmd == 'split':
            # 应用命令行参数覆盖
            config.max_chunk_duration_s = args.max_duration
            config.audio_format = args.format
            if args.min_silence is not None:
                config.min_silence_duration_ms = args.min_silence
            if args.parallel:
                config.enable_parallel = True
                config.max_workers = args.workers
            
            result_dir = cmd_split(args.audio, args.out_dir, config)
            logger.info(f"分割操作完成: {result_dir}")
            
        elif args.cmd == 'merge':
            result_file = cmd_merge(args.chunks_dir, args.out, config)
            logger.info(f"合并操作完成: {result_file}")
            
    except KeyboardInterrupt:
        logger.info("\n用户中断操作")
        return 1
    except Exception as e:
        logger.error(f"操作失败: {e}")
        if args.verbose:
            import traceback
            traceback.print_exc()
        return 1
    
    return 0


if __name__ == '__main__':
    exit(main())