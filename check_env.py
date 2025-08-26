#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
环境检查脚本
验证前后端开发环境和依赖是否完整
"""

import sys
import subprocess
import json
from pathlib import Path

def check_python():
    """检查Python环境"""
    print("🐍 检查Python环境...")
    version = sys.version_info
    if version.major >= 3 and version.minor >= 7:
        print(f"  ✅ Python {version.major}.{version.minor}.{version.micro}")
        return True
    else:
        print(f"  ❌ Python版本过低: {version.major}.{version.minor}.{version.micro}")
        print("     需要Python 3.7+")
        return False

def check_pip_packages():
    """检查Python包依赖"""
    print("\n📦 检查Python依赖...")
    
    required_packages = [
        'flask', 'flask_cors', 'werkzeug',
        'pydub', 'faster_whisper', 'tqdm',
        'requests'  # 用于API测试
    ]
    
    missing = []
    for package in required_packages:
        try:
            __import__(package.replace('-', '_'))
            print(f"  ✅ {package}")
        except ImportError:
            print(f"  ❌ {package} - 缺失")
            missing.append(package)
    
    if missing:
        print(f"\n💡 安装缺失的包:")
        print(f"   pip install {' '.join(missing)}")
        return False
    
    return True

def check_node():
    """检查Node.js环境"""
    print("\n🟢 检查Node.js环境...")
    try:
        result = subprocess.run(['node', '--version'], 
                              capture_output=True, text=True)
        if result.returncode == 0:
            version = result.stdout.strip()
            print(f"  ✅ Node.js {version}")
            return True
        else:
            print("  ❌ Node.js未安装")
            return False
    except FileNotFoundError:
        print("  ❌ Node.js未找到")
        return False

def check_npm():
    """检查npm环境"""
    print("\n📦 检查npm环境...")
    try:
        result = subprocess.run(['npm', '--version'], 
                              capture_output=True, text=True)
        if result.returncode == 0:
            version = result.stdout.strip()
            print(f"  ✅ npm {version}")
            return True
        else:
            print("  ❌ npm未安装")
            return False
    except FileNotFoundError:
        print("  ❌ npm未找到")
        return False

def check_frontend_deps():
    """检查前端依赖"""
    print("\n🎨 检查前端依赖...")
    
    frontend_dir = Path("audio-processor-frontend")
    if not frontend_dir.exists():
        print("  ❌ 前端目录不存在")
        return False
    
    package_json = frontend_dir / "package.json"
    node_modules = frontend_dir / "node_modules"
    
    if not package_json.exists():
        print("  ❌ package.json不存在")
        return False
    
    if not node_modules.exists():
        print("  ⚠️  node_modules不存在，需要安装依赖")
        print("     cd audio-processor-frontend && npm install")
        return False
    
    print("  ✅ 前端依赖目录存在")
    return True

def check_project_structure():
    """检查项目结构"""
    print("\n📁 检查项目结构...")
    
    required_files = [
        "manual_chunk_merge_optimized.py",
        "app.py",
        "requirements-api.txt",
        "start-services.bat",
        "audio-processor-frontend/package.json",
        "audio-processor-frontend/next.config.mjs"
    ]
    
    missing = []
    for file_path in required_files:
        path = Path(file_path)
        if path.exists():
            print(f"  ✅ {file_path}")
        else:
            print(f"  ❌ {file_path} - 缺失")
            missing.append(file_path)
    
    return len(missing) == 0

def check_ffmpeg():
    """检查ffmpeg（可选）"""
    print("\n🎵 检查ffmpeg（可选）...")
    try:
        result = subprocess.run(['ffmpeg', '-version'], 
                              capture_output=True, text=True)
        if result.returncode == 0:
            print("  ✅ ffmpeg已安装")
            return True
        else:
            print("  ⚠️  ffmpeg未安装（部分音频格式可能不支持）")
            return False
    except FileNotFoundError:
        print("  ⚠️  ffmpeg未找到（部分音频格式可能不支持）")
        return False

def main():
    """主检查函数"""
    print("🧪 音频处理工具 - 环境检查")
    print("=" * 50)
    
    checks = [
        ("Python环境", check_python),
        ("Python依赖", check_pip_packages),
        ("Node.js环境", check_node),
        ("npm环境", check_npm),
        ("前端依赖", check_frontend_deps),
        ("项目结构", check_project_structure),
        ("ffmpeg支持", check_ffmpeg),
    ]
    
    passed = 0
    total = len(checks)
    critical_failed = False
    
    for name, check_func in checks:
        try:
            if check_func():
                passed += 1
            elif name in ["Python环境", "Python依赖", "Node.js环境", "npm环境"]:
                critical_failed = True
        except Exception as e:
            print(f"❌ {name} 检查异常: {e}")
            if name in ["Python环境", "Python依赖", "Node.js环境", "npm环境"]:
                critical_failed = True
    
    print("\n" + "=" * 50)
    print(f"📊 检查结果: {passed}/{total} 通过")
    
    if critical_failed:
        print("❌ 关键环境检查失败，请安装缺失的依赖")
        print("\n💡 安装指南:")
        print("   Python: https://www.python.org/downloads/")
        print("   Node.js: https://nodejs.org/")
        print("   依赖: pip install -r requirements-api.txt")
    elif passed >= total - 1:  # 允许ffmpeg缺失
        print("✅ 环境检查基本通过！")
        print("\n🚀 启动服务:")
        print("   方式1: start-services.bat")
        print("   方式2: python app.py & cd audio-processor-frontend && npm run dev")
        print("\n🧪 测试API:")
        print("   python test_api.py")
    else:
        print("⚠️  部分检查失败，请修复后重试")

if __name__ == '__main__':
    main()