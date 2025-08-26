#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Flask后端API服务
为前端提供音频分块和字幕合并功能的API接口
"""

import os
import json
import time
import subprocess
import tempfile
import shutil
import sys
from pathlib import Path
from typing import Dict, Any, Generator
from flask import Flask, request, jsonify, Response, send_file
from flask_cors import CORS
from werkzeug.utils import secure_filename

import logging

# 配置日志
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = Flask(__name__)
CORS(app)

# 配置
UPLOAD_FOLDER = Path("uploads")
CHUNKS_FOLDER = Path("chunks")
UPLOAD_FOLDER.mkdir(exist_ok=True)
CHUNKS_FOLDER.mkdir(exist_ok=True)

app.config['UPLOAD_FOLDER'] = str(UPLOAD_FOLDER)
app.config['MAX_CONTENT_LENGTH'] = 500 * 1024 * 1024  # 500MB

# 允许的文件扩展名
ALLOWED_EXTENSIONS = {
    'wav', 'mp3', 'ogg', 'flac', 'm4a', 'aac',
    'mp4', 'avi', 'mov', 'mkv', 'webm'
}

def allowed_file(filename: str) -> bool:
    """检查文件扩展名是否允许"""
    return '.' in filename and \
           filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

def stream_command_output(cmd: list, cwd: str | None = None) -> Generator[Dict[str, Any], None, None]:
    """流式执行命令并返回输出"""
    try:
        # 如果没有指定工作目录，使用当前脚本的目录
        if cwd is None:
            cwd = str(Path(__file__).parent.absolute())
        
        logger.info(f"执行命令: {' '.join(cmd)}")
        logger.info(f"工作目录: {cwd}")
        
        process = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,  # 分离捕获stderr
            universal_newlines=True,
            cwd=str(cwd),
            bufsize=1,
            encoding='utf-8',  # 明确指定编码
            errors='replace'   # 处理编码错误
        )
        
        if not process.stdout:
            raise RuntimeError("无法获取命令输出")
        
        current_progress = 0
        total_steps = 100
        
        # 同时读取stdout和stderr
        import select
        import threading
        
        all_output = []
        
        def read_stream(stream, output_list, stream_name):
            """读取流输出"""
            try:
                for line in iter(stream.readline, ''):
                    if line:
                        output_list.append((stream_name, line.strip()))
            except Exception as e:
                output_list.append((stream_name, f"读取{stream_name}异常: {e}"))
        
        # 启动线程读取stdout和stderr
        stdout_thread = threading.Thread(target=read_stream, args=(process.stdout, all_output, 'stdout'))
        stderr_thread = threading.Thread(target=read_stream, args=(process.stderr, all_output, 'stderr'))
        
        stdout_thread.start()
        stderr_thread.start()
        
        # 等待进程结束或线程完成
        while process.poll() is None or len(all_output) > 0:
            if all_output:
                stream_name, line = all_output.pop(0)
                logger.info(f"{stream_name}: {line}")
                
                # 解析进度信息
                if "%" in line or "progress" in line.lower():
                    try:
                        import re
                        percentage_match = re.search(r'(\d+)%', line)
                        if percentage_match:
                            current_progress = min(int(percentage_match.group(1)), 99)
                    except:
                        current_progress = min(current_progress + 10, 99)
                else:
                    current_progress = min(current_progress + 5, 99)
                
                yield {
                    "type": "progress",
                    "progress": current_progress,
                    "message": line,
                    "stream": stream_name
                }
            else:
                import time
                time.sleep(0.1)
        
        # 等待线程结束
        stdout_thread.join(timeout=5)
        stderr_thread.join(timeout=5)
        
        # 等待进程结束
        return_code = process.wait()
        
        if return_code == 0:
            yield {
                "type": "progress",
                "progress": 100,
                "message": "处理完成"
            }
        else:
            # 获取所有剩余输出
            remaining_output = []
            for stream_name, line in all_output:
                remaining_output.append(f"{stream_name}: {line}")
            
            error_message = f"命令执行失败，退出码: {return_code}"
            if remaining_output:
                error_message += f"\n详细错误: {'; '.join(remaining_output[-5:])}"
            
            yield {
                "type": "error",
                "message": error_message,
                "return_code": return_code
            }
            
    except Exception as e:
        logger.error(f"命令执行异常: {e}")
        yield {
            "type": "error",
            "message": f"执行异常: {str(e)}"
        }

@app.route('/api/split-audio', methods=['POST'])
def split_audio():
    """音频分割API"""
    try:
        # 检查文件
        if 'audio' not in request.files:
            return jsonify({"error": "没有找到音频文件"}), 400
        
        file = request.files['audio']
        if file.filename == '':
            return jsonify({"error": "没有选择文件"}), 400
        
        if not file.filename:
            return jsonify({"error": "文件名为空"}), 400
            
        if not allowed_file(file.filename):
            return jsonify({"error": "不支持的文件格式"}), 400
        
        # 保存上传的文件
        if not file.filename:
            return jsonify({"error": "文件名为空"}), 400
            
        filename = secure_filename(file.filename)
        timestamp = str(int(time.time()))
        safe_filename = f"{timestamp}_{filename}"
        file_path = UPLOAD_FOLDER / safe_filename
        file.save(str(file_path))
        
        # 获取配置
        config_str = request.form.get('config', '{}')
        config = json.loads(config_str)
        
        # 准备输出目录
        output_dir = CHUNKS_FOLDER / f"temp_audio_chunks_{timestamp}"
        
        # 构建命令
        script_path = Path(__file__).parent / 'manual_chunk_merge_optimized.py'
        cmd = [
            sys.executable, str(script_path), 'split',
            str(file_path),
            '-o', str(output_dir),
            '--max-duration', str(config.get('max_chunk_duration_s', 180)),
            '--format', config.get('audio_format', 'wav')
        ]
        
        # 添加VAD配置参数
        if 'min_silence_duration_ms' in config:
            cmd.extend(['--min-silence', str(config['min_silence_duration_ms'])])
        
        if config.get('enable_parallel', True):
            cmd.extend(['--parallel', '--workers', str(config.get('max_workers', 4))])
        
        def generate():
            try:
                # 流式执行命令
                for update in stream_command_output(cmd):
                    yield f"data: {json.dumps(update)}\n\n"
                
                # 检查结果
                manifest_file = output_dir / "manifest.json"
                if manifest_file.exists():
                    manifest = json.loads(manifest_file.read_text(encoding='utf-8'))
                    
                    result = {
                        "type": "result",
                        "success": True,
                        "message": "音频分割完成",
                        "output_dir": str(output_dir),
                        "chunks": manifest.get("chunks", []),
                        "statistics": {
                            "total_chunks": len(manifest.get("chunks", [])),
                            "total_duration": manifest.get("total_duration_ms", 0) / 1000,
                            "audio_format": config.get('audio_format', 'wav')
                        }
                    }
                else:
                    result = {
                        "type": "result",
                        "success": False,
                        "message": "分割失败：未找到输出文件"
                    }
                
                yield f"data: {json.dumps(result)}\n\n"
                
            except Exception as e:
                error_result = {
                    "type": "result",
                    "success": False,
                    "message": f"处理异常: {str(e)}"
                }
                yield f"data: {json.dumps(error_result)}\n\n"
            finally:
                # 清理上传的文件
                try:
                    file_path.unlink()
                except:
                    pass
        
        return Response(generate(), mimetype='text/event-stream', headers={
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
            'Access-Control-Allow-Origin': '*'
        })
        
    except Exception as e:
        logger.error(f"分割音频异常: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/api/load-srt-data', methods=['GET'])
def load_srt_data():
    """读取SRT数据API"""
    try:
        chunks_dir = request.args.get('chunks_dir')
        
        if not chunks_dir:
            return jsonify({"error": "没有指定分块目录"}), 400
        
        chunks_path = Path(chunks_dir)
        if not chunks_path.exists():
            return jsonify({"error": "分块目录不存在"}), 400
        
        logger.info(f"开始读取SRT数据： {chunks_path}")
        
        # 读取manifest获取音频块信息
        manifest_file = chunks_path / "manifest.json"
        if not manifest_file.exists():
            return jsonify({"error": "manifest.json文件不存在"}), 400
            
        try:
            manifest = json.loads(manifest_file.read_text(encoding='utf-8'))
            chunks = manifest.get("chunks", [])
        except Exception as e:
            return jsonify({"error": f"读取manifest.json失败: {str(e)}"}), 400
        
        srt_data = {}
        loaded_files = []
        
        # 为每个音频块查找对应的SRT文件
        for chunk in chunks:
            chunk_id = str(chunk['idx'])
            
            # 生成可能的SRT文件名列表
            audio_file = Path(chunk['file'])
            srt_candidates = [
                chunks_path / f"{audio_file.stem}.srt",  # chunk_1_0-120000.srt
                chunks_path / f"{audio_file.stem}_gemini_norm.srt",  # chunk_1_0-120000_gemini_norm.srt
                chunks_path / f"{audio_file.stem}_gemini.srt",  # chunk_1_0-120000_gemini.srt
                chunks_path / f"chunk_{chunk_id}.srt",  # chunk_1.srt
                chunks_path / f"{chunk_id}.srt",  # 1.srt
            ]
            
            # 查找存在的SRT文件
            srt_file_found = None
            for srt_candidate in srt_candidates:
                if srt_candidate.exists():
                    srt_file_found = srt_candidate
                    break
            
            # 如果没有找到精确匹配，尝试模糊匹配
            if not srt_file_found:
                for srt_file in chunks_path.glob("*.srt"):
                    if f"chunk_{chunk_id}" in srt_file.name or f"_{chunk_id}_" in srt_file.name:
                        srt_file_found = srt_file
                        break
            
            # 读取SRT文件内容
            if srt_file_found:
                try:
                    srt_content = srt_file_found.read_text(encoding='utf-8').strip()
                    if srt_content:
                        srt_data[chunk_id] = srt_content
                        loaded_files.append({
                            "chunk_id": chunk_id,
                            "file": str(srt_file_found),
                            "size": len(srt_content)
                        })
                        logger.info(f"已读取SRT文件: {srt_file_found}")
                except Exception as e:
                    logger.warning(f"读取SRT文件失败 {srt_file_found}: {e}")
        
        result = {
            "success": True,
            "message": f"成功读取 {len(loaded_files)} 个SRT文件",
            "srt_data": srt_data,
            "loaded_files": loaded_files,
            "total_chunks": len(chunks),
            "loaded_count": len(loaded_files)
        }
        
        return jsonify(result)
        
    except Exception as e:
        logger.error(f"读取SRT数据异常: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/api/save-srt-data', methods=['POST'])
def save_srt_data():
    """保存SRT数据到文件API"""
    try:
        data = request.get_json()
        chunks_dir = data.get('chunks_dir')
        srt_data = data.get('srt_data', {})
        
        if not chunks_dir:
            return jsonify({"error": "没有指定分块目录"}), 400
            
        if not srt_data:
            return jsonify({"error": "没有SRT数据"}), 400
        
        chunks_path = Path(chunks_dir)
        if not chunks_path.exists():
            return jsonify({"error": "分块目录不存在"}), 400
        
        logger.info(f"开始保存SRT数据到: {chunks_path}")
        
        # 读取manifest获取音频块信息
        manifest_file = chunks_path / "manifest.json"
        if not manifest_file.exists():
            return jsonify({"error": "manifest.json文件不存在"}), 400
            
        try:
            manifest = json.loads(manifest_file.read_text(encoding='utf-8'))
            chunks = manifest.get("chunks", [])
        except Exception as e:
            return jsonify({"error": f"读取manifest.json失败: {str(e)}"}), 400
        
        saved_files = []
        errors = []
        
        # 为每个音频块保存对应的SRT文件
        for chunk in chunks:
            chunk_id = str(chunk['idx'])
            if chunk_id in srt_data and srt_data[chunk_id].strip():
                try:
                    # 生成SRT文件名
                    audio_file = Path(chunk['file'])
                    srt_filename = audio_file.stem + '.srt'
                    srt_path = chunks_path / srt_filename
                    
                    # 写入SRT内容
                    srt_content = srt_data[chunk_id].strip()
                    srt_path.write_text(srt_content, encoding='utf-8')
                    
                    saved_files.append({
                        "chunk_id": chunk_id,
                        "file": str(srt_path),
                        "size": len(srt_content)
                    })
                    
                    logger.info(f"已保存SRT文件: {srt_path}")
                    
                except Exception as e:
                    error_msg = f"保存音频块 {chunk_id} 的SRT文件失败: {str(e)}"
                    errors.append(error_msg)
                    logger.error(error_msg)
        
        result = {
            "success": True,
            "message": f"成功保存 {len(saved_files)} 个SRT文件",
            "saved_files": saved_files,
            "errors": errors,
            "total_chunks": len(chunks),
            "saved_count": len(saved_files)
        }
        
        if errors:
            result["message"] += f", {len(errors)} 个错误"
        
        return jsonify(result)
        
    except Exception as e:
        logger.error(f"保存SRT数据异常: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/api/merge-srt', methods=['POST'])
def merge_srt():
    """字幕合并API"""
    try:
        data = request.get_json()
        chunks_dir = data.get('chunks_dir')
        config = data.get('config', {})
        
        if not chunks_dir:
            return jsonify({"error": "没有指定分块目录"}), 400
        
        chunks_path = Path(chunks_dir)
        if not chunks_path.exists():
            return jsonify({"error": "分块目录不存在"}), 400
        
        # 构建命令
        script_path = Path(__file__).parent / 'manual_chunk_merge_optimized.py'
        cmd = [
            sys.executable, str(script_path), 'merge',
            str(chunks_path)
        ]
        
        def generate():
            try:
                # 流式执行命令
                for update in stream_command_output(cmd):
                    yield f"data: {json.dumps(update)}\n\n"
                
                # 检查结果
                merged_file = chunks_path / "merged.srt"
                report_file = chunks_path / "merge_report.json"
                
                if merged_file.exists():
                    result = {
                        "type": "result",
                        "success": True,
                        "message": "字幕合并完成",
                        "merged_file": str(merged_file),
                        "statistics": {}
                    }
                    
                    # 读取处理报告
                    if report_file.exists():
                        try:
                            report = json.loads(report_file.read_text(encoding='utf-8'))
                            result["statistics"] = report.get("statistics", {})
                        except:
                            pass
                else:
                    result = {
                        "type": "result",
                        "success": False,
                        "message": "合并失败：未找到输出文件"
                    }
                
                yield f"data: {json.dumps(result)}\n\n"
                
            except Exception as e:
                error_result = {
                    "type": "result",
                    "success": False,
                    "message": f"处理异常: {str(e)}"
                }
                yield f"data: {json.dumps(error_result)}\n\n"
        
        return Response(generate(), mimetype='text/event-stream', headers={
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
            'Access-Control-Allow-Origin': '*'
        })
        
    except Exception as e:
        logger.error(f"合并字幕异常: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/api/download', methods=['GET'])
def download_file():
    """文件下载API"""
    try:
        file_path = request.args.get('file')
        if not file_path:
            logger.error("下载API: 没有指定文件路径")
            return jsonify({"error": "没有指定文件路径"}), 400
        
        logger.info(f"下载API请求: {file_path}")
        
        # 标准化路径（处理Windows和Unix路径分隔符）
        file_path = file_path.replace('\\', '/').replace('\\', '/')
        path = Path(file_path)
        
        logger.info(f"标准化后的路径: {path}")
        logger.info(f"绝对路径: {path.resolve()}")
        logger.info(f"文件是否存在: {path.exists()}")
        
        if not path.exists():
            # 如果路径不存在，尝试相对于当前目录
            relative_path = Path(__file__).parent / path
            logger.info(f"尝试相对路径: {relative_path}")
            if relative_path.exists():
                path = relative_path
            else:
                logger.error(f"文件不存在: {path} 和 {relative_path}")
                return jsonify({"error": "文件不存在"}), 404
        
        # 安全检查：确保文件在允许的目录内
        allowed_dirs = [CHUNKS_FOLDER, UPLOAD_FOLDER]
        is_allowed = False
        
        for allowed_dir in allowed_dirs:
            try:
                path.resolve().relative_to(allowed_dir.resolve())
                is_allowed = True
                break
            except ValueError:
                continue
        
        if not is_allowed:
            logger.error(f"访问被拒绝: {path} 不在允许的目录内")
            return jsonify({"error": "访问被拒绝"}), 403
        
        logger.info(f"发送文件: {path}")
        return send_file(str(path), as_attachment=True, download_name=path.name)
        
    except Exception as e:
        logger.error(f"下载文件异常: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/api/check-directory', methods=['GET'])
def check_directory():
    """检查目录是否存在API"""
    try:
        path = request.args.get('path')
        if not path:
            return jsonify({"error": "没有指定目录路径"}), 400
        
        path_obj = Path(path)
        
        # 安全检查：确保路径在允许的目录内
        # 只允许检查chunks目录内的路径
        if not str(path_obj.resolve()).startswith(str(CHUNKS_FOLDER.resolve())):
            return jsonify({"error": "访问被拒绝"}), 403
        
        # 检查目录是否存在
        if path_obj.exists() and path_obj.is_dir():
            # 检查目录是否包含必要的文件（如manifest.json）
            manifest_file = path_obj / "manifest.json"
            if manifest_file.exists():
                return jsonify({
                    "exists": True,
                    "valid": True,
                    "message": "目录存在且有效"
                })
            else:
                return jsonify({
                    "exists": True,
                    "valid": False,
                    "message": "目录存在但缺少必要文件"
                })
        else:
            return jsonify({
                "exists": False,
                "valid": False,
                "message": "目录不存在"
            })
        
    except Exception as e:
        logger.error(f"检查目录异常: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/api/delete-project', methods=['DELETE'])
def delete_project():
    """删除项目文件API"""
    try:
        data = request.get_json()
        project_path = data.get('path')
        
        if not project_path:
            return jsonify({"error": "没有指定项目路径"}), 400
        
        path_obj = Path(project_path)
        
        # 安全检查：确保路径在允许的目录内
        if not str(path_obj.resolve()).startswith(str(CHUNKS_FOLDER.resolve())):
            return jsonify({"error": "访问被拒绝：路径不在允许的目录内"}), 403
        
        # 检查路径是否存在
        if not path_obj.exists():
            return jsonify({"error": "项目路径不存在"}), 404
        
        # 检查是否是目录
        if not path_obj.is_dir():
            return jsonify({"error": "指定路径不是目录"}), 400
        
        # 计算要删除的文件数量（用于反馈）
        file_count = 0
        for item in path_obj.rglob('*'):
            if item.is_file():
                file_count += 1
        
        try:
            # 删除整个项目目录
            shutil.rmtree(str(path_obj))
            
            logger.info(f"成功删除项目目录: {path_obj}")
            
            return jsonify({
                "success": True,
                "message": f"项目已删除",
                "deleted_files": file_count,
                "deleted_path": str(path_obj)
            })
            
        except Exception as e:
            logger.error(f"删除项目目录失败: {e}")
            return jsonify({"error": f"删除项目失败: {str(e)}"}), 500
        
    except Exception as e:
        logger.error(f"删除项目异常: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/api/get-manifest', methods=['GET'])
def get_manifest():
    """获取manifest.json文件内容API"""
    try:
        path = request.args.get('path')
        if not path:
            return jsonify({"error": "没有指定目录路径"}), 400
        
        path_obj = Path(path)
        
        # 安全检查：确保路径在允许的目录内
        if not str(path_obj.resolve()).startswith(str(CHUNKS_FOLDER.resolve())):
            return jsonify({"error": "访问被拒绝"}), 403
        
        # 首先尝试读取项目元数据文件
        project_metadata_file = path_obj / "project_metadata.json"
        if project_metadata_file.exists():
            try:
                project_metadata = json.loads(project_metadata_file.read_text(encoding='utf-8'))
                # 也读取manifest文件以获取chunks信息
                manifest_file = path_obj / "manifest.json"
                if manifest_file.exists():
                    manifest_content = json.loads(manifest_file.read_text(encoding='utf-8'))
                    # 合并数据，优先使用project_metadata中的信息
                    combined_data = {
                        **manifest_content,
                        "source_file": project_metadata.get("source_file", manifest_content.get("source_file", "")),
                        "project_name": project_metadata.get("project_name", manifest_content.get("project_name", "")),
                        "project_metadata": project_metadata
                    }
                    return jsonify({
                        "success": True,
                        "manifest": combined_data,
                        "source": "project_metadata_and_manifest"
                    })
                else:
                    # 只有project_metadata文件
                    return jsonify({
                        "success": True,
                        "manifest": {
                            "source_file": project_metadata.get("source_file", ""),
                            "project_name": project_metadata.get("project_name", ""),
                            "chunks": [],
                            "project_metadata": project_metadata
                        },
                        "source": "project_metadata_only"
                    })
            except Exception as e:
                logger.warning(f"读取project_metadata.json失败: {e}")
        
        # 如果project_metadata不存在或读取失败，尝试读取manifest.json
        manifest_file = path_obj / "manifest.json"
        if not manifest_file.exists():
            return jsonify({"error": "manifest.json文件不存在"}), 404
        
        try:
            manifest_content = json.loads(manifest_file.read_text(encoding='utf-8'))
            return jsonify({
                "success": True,
                "manifest": manifest_content,
                "source": "manifest_only"
            })
        except Exception as e:
            return jsonify({"error": f"读取manifest.json失败: {str(e)}"}), 500
        
    except Exception as e:
        logger.error(f"获取manifest异常: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/api/list-chunks', methods=['GET'])
def list_chunks():
    """列出分块目录API"""
    try:
        chunks_dirs = []
        for item in CHUNKS_FOLDER.iterdir():
            if item.is_dir() and item.name.startswith('temp_audio_chunks_'):
                # 先尝试读取project_metadata.json
                project_metadata_file = item / "project_metadata.json"
                project_info = None
                
                if project_metadata_file.exists():
                    try:
                        project_metadata = json.loads(project_metadata_file.read_text(encoding='utf-8'))
                        project_info = {
                            "path": str(item),
                            "name": item.name,
                            "created": project_metadata.get("created_at", ""),
                            "total_chunks": project_metadata.get("total_chunks", 0),
                            "source_file": project_metadata.get("source_file", ""),
                            "project_name": project_metadata.get("project_name", ""),
                            "status": project_metadata.get("status", "unknown"),
                            "success_chunks": project_metadata.get("success_chunks", 0),
                            "total_duration_seconds": project_metadata.get("total_duration_seconds", 0),
                            "metadata_source": "project_metadata"
                        }
                    except Exception as e:
                        logger.warning(f"读取project_metadata.json失败: {e}")
                
                # 如果没有project_metadata或读取失败，则读取manifest.json
                if not project_info:
                    manifest_file = item / "manifest.json"
                    if manifest_file.exists():
                        try:
                            manifest = json.loads(manifest_file.read_text(encoding='utf-8'))
                            project_info = {
                                "path": str(item),
                                "name": item.name,
                                "created": manifest.get("created_at", ""),
                                "total_chunks": len(manifest.get("chunks", [])),
                                "source_file": manifest.get("source_file", manifest.get("source", "").split("/")[-1] if manifest.get("source") else ""),
                                "project_name": manifest.get("project_name", ""),
                                "status": "unknown",
                                "success_chunks": len([c for c in manifest.get("chunks", []) if c.get("status") == "success"]),
                                "total_duration_seconds": sum(c.get("duration_ms", 0) for c in manifest.get("chunks", [])) / 1000,
                                "metadata_source": "manifest"
                            }
                        except Exception as e:
                            logger.warning(f"读取manifest.json失败: {e}")
                            continue
                
                if project_info:
                    chunks_dirs.append(project_info)
        
        # 按创建时间倒序排列
        chunks_dirs.sort(key=lambda x: x.get("created", ""), reverse=True)
        
        return jsonify({"chunks_dirs": chunks_dirs})
        
    except Exception as e:
        logger.error(f"列出分块目录异常: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/api/save-config', methods=['POST'])
def save_config():
    """保存配置API"""
    try:
        data = request.get_json()
        if not data:
            return jsonify({"error": "没有配置数据"}), 400
        
        # 配置文件路径
        config_file = Path(__file__).parent / 'user_config.json'
        
        # 保存配置
        config_file.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
        
        logger.info(f"配置已保存到: {config_file}")
        
        return jsonify({
            "success": True,
            "message": "配置保存成功",
            "saved_at": int(time.time())
        })
        
    except Exception as e:
        logger.error(f"保存配置异常: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/api/load-config', methods=['GET'])
def load_config():
    """加载配置API"""
    try:
        config_file = Path(__file__).parent / 'user_config.json'
        
        if config_file.exists():
            config_data = json.loads(config_file.read_text(encoding='utf-8'))
            return jsonify({
                "success": True,
                "config": config_data,
                "message": "配置加载成功"
            })
        else:
            # 返回默认配置
            default_config = {
                "target_sr": 16000,
                "target_channels": 1,
                "audio_format": "wav",
                "audio_bitrate": "24k",
                "audio_gain_db": 0.0,
                "max_chunk_duration_s": 180,
                "min_silence_duration_ms": 1000,
                "enable_parallel": True,
                "max_workers": 4
            }
            return jsonify({
                "success": True,
                "config": default_config,
                "message": "使用默认配置"
            })
        
    except Exception as e:
        logger.error(f"加载配置异常: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/api/health', methods=['GET'])
def health_check():
    """健康检查API"""
    return jsonify({
        "status": "healthy",
        "timestamp": int(time.time()),
        "version": "1.0.0"
    })

if __name__ == '__main__':
    app.run(debug=True, host='0.0.0.0', port=5000)