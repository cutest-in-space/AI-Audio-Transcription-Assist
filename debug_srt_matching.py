#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
调试SRT文件匹配逻辑
"""

import json
from pathlib import Path
import sys

def find_chunk_srt_debug(chunk_rec, search_dir):
    """调试版本的查找块对应的SRT文件"""
    base = Path(chunk_rec['file'])
    
    print(f"\n=== 调试音频块 {chunk_rec['idx']} ===")
    print(f"音频文件: {chunk_rec['file']}")
    print(f"基础名: {base.stem}")
    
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
    
    print("候选文件:")
    for i, cand in enumerate(candidates):
        exists = cand.exists()
        print(f"  {i+1}. {cand.name} - {'存在' if exists else '不存在'}")
        if exists:
            print(f"     -> 找到匹配文件: {cand}")
            return cand
    
    # 模糊匹配: 更严格的匹配逻辑，避免重复使用
    idx = chunk_rec.get('idx')
    if idx is not None:
        print(f"开始模糊匹配，索引: {idx}")
        
        # 按索引进行更精确的匹配，避免一个SRT文件被多个块重复使用
        patterns = [
            f"chunk_{idx}_*",  # chunk_1_xxx 格式
            f"*chunk_{idx}_*", # xxx_chunk_1_xxx 格式
        ]
        
        for pattern in patterns:
            print(f"  尝试模式: {pattern}")
            matches = list(search_dir.glob(f"{pattern}.srt"))
            print(f"    匹配结果: {[m.name for m in matches]}")
            if matches:
                best_match = matches[0]
                print(f"    -> 选择: {best_match}")
                return best_match
    
    print("未找到匹配的SRT文件")
    return None

def main():
    if len(sys.argv) != 2:
        print("使用方法: python debug_srt_matching.py <chunks_dir>")
        sys.exit(1)
    
    chunks_dir = Path(sys.argv[1])
    if not chunks_dir.exists():
        print(f"目录不存在: {chunks_dir}")
        sys.exit(1)
    
    manifest_file = chunks_dir / "manifest.json"
    if not manifest_file.exists():
        print(f"manifest.json不存在: {manifest_file}")
        sys.exit(1)
    
    # 加载清单
    manifest = json.loads(manifest_file.read_text(encoding='utf-8'))
    chunks = manifest.get("chunks", [])
    
    print(f"总音频块数: {len(chunks)}")
    print(f"检查目录: {chunks_dir}")
    
    # 列出所有SRT文件
    srt_files = list(chunks_dir.glob("*.srt"))
    print(f"\n现有SRT文件: {[f.name for f in srt_files]}")
    
    # 调试每个音频块的匹配过程
    for chunk in chunks:
        result = find_chunk_srt_debug(chunk, chunks_dir)
        if result:
            print(f"块 {chunk['idx']} -> {result.name}")
        else:
            print(f"块 {chunk['idx']} -> 无匹配")

if __name__ == "__main__":
    main()