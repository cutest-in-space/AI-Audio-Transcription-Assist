#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
优化版手动分块合并工具测试脚本

用于验证工具的各项功能是否正常工作
"""

import os
import sys
import json
import tempfile
from pathlib import Path

# 添加当前目录到Python路径
sys.path.insert(0, str(Path(__file__).parent))

try:
    from manual_chunk_merge_optimized import (
        ProcessingConfig, 
        parse_and_normalize_srt,
        parse_srt_blocks,
        build_srt_from_blocks,
        ms_to_time_string,
        time_string_to_ms
    )
    print("✅ 模块导入成功")
except ImportError as e:
    print(f"❌ 模块导入失败: {e}")
    sys.exit(1)

def test_time_conversion():
    """测试时间转换功能"""
    print("\n🧪 测试时间转换功能...")
    
    test_cases = [
        (0, "00:00:00,000"),
        (1000, "00:00:01,000"),
        (61000, "00:01:01,000"),
        (3661000, "01:01:01,000"),
        (125500, "00:02:05,500")
    ]
    
    for ms, expected in test_cases:
        result = ms_to_time_string(ms)
        if result == expected:
            print(f"  ✅ {ms}ms -> {result}")
        else:
            print(f"  ❌ {ms}ms -> {result} (期望: {expected})")
            return False
    
    # 反向测试
    for expected_ms, time_str in test_cases:
        result = time_string_to_ms(time_str)
        if result == expected_ms:
            print(f"  ✅ {time_str} -> {result}ms")
        else:
            print(f"  ❌ {time_str} -> {result}ms (期望: {expected_ms})")
            return False
    
    return True

def test_srt_parsing():
    """测试SRT解析功能"""
    print("\n🧪 测试SRT解析功能...")
    
    sample_srt = """1
00:00:01,200 --> 00:00:03,800
こんにちは

2
00:00:04,000 --> 00:00:06,500
今日は天気がいいですね

3
00:00:07,000 --> 00:00:09,000
ありがとうございます
"""
    
    try:
        # 解析SRT
        blocks = parse_srt_blocks(sample_srt)
        if len(blocks) == 3:
            print(f"  ✅ 解析到 {len(blocks)} 个字幕块")
        else:
            print(f"  ❌ 期望3个字幕块，实际解析到 {len(blocks)} 个")
            return False
        
        # 重建SRT
        rebuilt = build_srt_from_blocks(blocks)
        if "こんにちは" in rebuilt and "天気がいい" in rebuilt:
            print("  ✅ SRT重建成功")
        else:
            print("  ❌ SRT重建失败")
            return False
        
        # 规范化测试
        normalized = parse_and_normalize_srt(sample_srt)
        if normalized and "こんにちは" in normalized:
            print("  ✅ SRT规范化成功")
        else:
            print("  ❌ SRT规范化失败")
            return False
            
    except Exception as e:
        print(f"  ❌ SRT处理异常: {e}")
        return False
    
    return True

def test_config_management():
    """测试配置管理功能"""
    print("\n🧪 测试配置管理功能...")
    
    try:
        # 创建配置
        config = ProcessingConfig(
            target_sr=22050,
            max_chunk_duration_s=120,
            enable_parallel=False
        )
        
        # 保存配置
        with tempfile.NamedTemporaryFile(mode='w', suffix='.json', delete=False) as f:
            config_path = Path(f.name)
            config.save_to_file(config_path)
        
        # 加载配置
        loaded_config = ProcessingConfig.load_from_file(config_path)
        
        if loaded_config.target_sr == 22050:
            print("  ✅ 配置保存和加载成功")
        else:
            print(f"  ❌ 配置值不匹配: {loaded_config.target_sr} != 22050")
            return False
        
        # 清理临时文件
        config_path.unlink()
        
    except Exception as e:
        print(f"  ❌ 配置管理异常: {e}")
        return False
    
    return True

def test_dependency_availability():
    """测试依赖可用性"""
    print("\n🧪 测试依赖可用性...")
    
    dependencies = {
        'pydub': 'AudioSegment',
        'faster_whisper.vad': 'VadOptions',
        'faster_whisper.audio': 'decode_audio'
    }
    
    for module_name, class_name in dependencies.items():
        try:
            module = __import__(module_name, fromlist=[class_name])
            getattr(module, class_name)
            print(f"  ✅ {module_name}.{class_name} 可用")
        except ImportError:
            print(f"  ⚠️  {module_name} 未安装 (可选)")
        except AttributeError:
            print(f"  ❌ {module_name}.{class_name} 不可用")
    
    # 测试tqdm（可选）
    try:
        import tqdm
        print("  ✅ tqdm 可用 (进度条支持)")
    except ImportError:
        print("  ⚠️  tqdm 未安装 (进度条将使用简化版本)")
    
    return True

def main():
    """运行所有测试"""
    print("🧪 优化版手动分块合并工具 - 功能测试")
    print("=" * 50)
    
    tests = [
        ("时间转换", test_time_conversion),
        ("SRT解析", test_srt_parsing),
        ("配置管理", test_config_management),
        ("依赖检查", test_dependency_availability)
    ]
    
    passed = 0
    total = len(tests)
    
    for name, test_func in tests:
        try:
            if test_func():
                passed += 1
            else:
                print(f"❌ {name} 测试失败")
        except Exception as e:
            print(f"❌ {name} 测试异常: {e}")
    
    print("\n" + "=" * 50)
    print(f"📊 测试结果: {passed}/{total} 通过")
    
    if passed == total:
        print("🎉 所有测试通过！工具可以正常使用。")
        return 0
    else:
        print("⚠️  部分测试失败，请检查依赖安装或环境配置。")
        return 1

if __name__ == '__main__':
    sys.exit(main())