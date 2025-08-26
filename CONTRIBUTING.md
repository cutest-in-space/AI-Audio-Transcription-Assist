# 贡献指南

欢迎参与本项目！请遵循以下指南进行贡献：

## 🛠️ 开发环境设置

1. 克隆仓库：
```bash
git clone https://github.com/yourusername/yourproject.git
cd yourproject
```

2. 安装Python依赖：
```bash
pip install -r requirements.txt
```

3. 安装前端依赖：
```bash
cd audio-processor-frontend
npm install
```

## 📝 代码提交规范

- 使用语义化提交信息（如：feat: 添加新功能）
- 单个PR专注于一个功能/修复
- 保持代码风格一致（使用项目中的格式化配置）

## 🔁 PR流程

1. Fork本仓库
2. 创建特性分支 (`git checkout -b feature/your-feature`)
3. 提交更改 (`git commit -am 'Add some feature'`)
4. 推送到分支 (`git push origin feature/your-feature`)
5. 创建Pull Request

## 🧪 测试要求

- 提交前运行所有测试：
```bash
python test_api.py
python test_integration.py
python test_tool.py
```

- 新功能需包含单元测试
- 修改现有功能需更新相关测试

## 💬 沟通渠道

- 使用GitHub Issues讨论功能建议和问题报告
- 重大变更请先创建提案Issue讨论