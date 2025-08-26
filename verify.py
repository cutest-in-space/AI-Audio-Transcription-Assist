#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
简单的功能验证脚本
"""

import sys
from pathlib import Path

# 添加当前目录到Python路径
sys.path.insert(0, str(Path(__file__).parent))

print("🧪 优化版手动分块合并工具 - 简单验证")
print("=" * 50)

try:
    print("📦 导入主模块...")
    from manual_chunk_merge_optimized import ProcessingConfig, ms_to_time_string
    print("✅ 主模块导入成功")
    
    print("\n⚙️  测试配置类...")
    config = ProcessingConfig()
    print(f"✅ 默认配置创建成功: 采样率={config.target_sr}Hz")
    
    print("\n🕐 测试时间转换...")
    test_ms = 125500  # 2分5.5秒
    time_str = ms_to_time_string(test_ms)
    print(f"✅ {test_ms}ms -> {time_str}")
    
    print("\n🎉 基本功能验证通过！")
    print("\n📋 使用说明:")
    print("   分割音频: python manual_chunk_merge_optimized.py split '音频文件.wav'")
    print("   合并字幕: python manual_chunk_merge_optimized.py merge '分块目录'")
    print("   查看帮助: python manual_chunk_merge_optimized.py --help")
    
except ImportError as e:
    print(f"❌ 模块导入失败: {e}")
    print("请检查Python环境或安装依赖：pip install -r requirements.txt")

except Exception as e:
    print(f"❌ 验证失败: {e}")

print("\n" + "=" * 50)