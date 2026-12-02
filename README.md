# 卡务助管管理系统

一套面向学校卡务助管团队的轻量化管理系统，用于替代微信群接龙、人工登记和 Excel 表格的管理方式，覆盖人员档案、考勤签到、工时统计、月度多退少补核算等核心业务。

## 技术栈

- **前端框架**: React 18 + TypeScript
- **构建工具**: Vite 5
- **UI 组件库**: Ant Design 5
- **本地数据库**: IndexedDB (Dexie.js)
- **Excel 读写**: SheetJS (xlsx)
- **数据可视化**: ECharts
- **日期处理**: Day.js
- **路由**: React Router v6 (HashRouter)

## 快速开始

```bash
# 安装依赖
npm ci

# 启动开发服务器
npm run dev
# 浏览器打开 http://localhost:5173/kawuzhuguan/

# 生产构建
npm run build
# 产物在 dist/ 目录

# 预览构建产物
npm run preview
# 浏览器打开 http://localhost:4173/kawuzhuguan/
```

## 功能模块

### 1. 工作台
- 当前月份整体工作情况概览
- 在岗人数、累计工时、达标/未达标人数、超额/不足工时、待结算人数
- 最近考勤活动和工作记录
- 月度工时完成情况图表（ECharts 柱状图）
- 快捷操作入口

### 2. 人员管理
- 人员档案 CRUD（姓名、学号、学院、联系方式、岗位类型、对接老师、在岗状态、入岗/离岗日期、备注）
- 按姓名/学号搜索，按岗位类型和在岗状态筛选
- 批量导入人员（Excel）
- 查看个人详情：近3月工时、考勤记录、工作记录
- 离职归档机制（不删除历史数据）

### 3. 考勤签到
- 创建考勤活动（例会/值班/其他）
- 批量勾选人员、批量设置考勤状态
- 工时规则：线下+2h、线上0、请假0、缺席-2h（可配置）
- 值班按实际起止时间计算
- 单人调整工时并填写原因
- 同一活动同一人员防重复

### 4. 工作内容记录
- 管理员统一登记工作内容
- 自动计算起止时间工作时长
- 防重复计时检测（关联考勤记录）
- 批量录入
- 按人员、月份、工作类型筛选

### 5. 工时统计
- 统一计算引擎：实际总工时 = 值班 + 例会 + 其他工作 − 扣减 + 人工调整
- 按日/周/月/学期查看
- 点击展开工时明细（考勤记录、工作记录、人工调整）
- 工时完成率可视化（ECharts）
- 人工补录工时（必填原因）
- 修改原始记录后自动重新计算
- Excel 导入导出

### 6. 多退少补管理
- **月度核算总览**: 参与人数、标准/实际工时总量、超额/不足总量、理论应补/退金额
- **个人结算明细**: 实际工时、差额、理论金额差额、核定补助、应退/应补、结算状态
- **月度账户及收支台账**: 月初余额、收入/支出合计、当前余额、资金流水
- **工时池调剂**: 超额/不足人员配对、调剂记录
- **月度结算与锁定**: 锁定后保存快照，不受后续规则修改影响

### 7. 系统设置
- 规则参数配置（时薪、标准工时、标准补助、例会工时、缺席扣减）
- JSON 完整备份与恢复
- 数据库记录统计
- 操作日志查看
- 清空全部数据（二次确认）

## 数据存储

所有数据存储在浏览器 IndexedDB 中，不依赖任何后端服务。

- 数据仅存储于当前浏览器和当前网站来源下
- 更换浏览器、电脑或域名不会自动迁移数据
- 清除浏览器网站数据可能导致数据丢失
- 请定期导出 JSON 备份

## Excel 兼容性

系统分析了原始《卡务助管工时统计表2026年秋季学期.xls》的结构：

- 月度表字段：序号、岗位类型、姓名、学号、工时、社团工时、差额、是否结清、具体金额
- 核算规则：差额 = 40 - 实际工时，金额 = 差额 × 12元/时
- 支持 .xls 和 .xlsx 格式导入导出
- 导出优先采用 .xlsx 格式，兼容 Excel 和 WPS

## 部署

项目保留 HashRouter，默认按 GitHub Pages 项目站点构建（`base: '/kawuzhuguan/'`），手机浏览器也可访问。

源代码根目录的 `index.html` 引用 `/src/main.tsx` 是 Vite 的正常开发入口。执行 `npm run build` 后，`dist/index.html` 会改为引用 `/kawuzhuguan/assets/index-*.js` 和编译后的 CSS。**GitHub Pages 必须部署 `dist/`，不能直接发布源码目录**，否则浏览器会请求 `main.tsx` 并出现 404/白屏。

### 方式一：GitHub Pages（推荐，免费 + 手机可访问）

1. 仓库为 [yijiayi1123-tech/kawuzhuguan](https://github.com/yijiayi1123-tech/kawuzhuguan)。当前本地目录已初始化 Git，当前分支为 `main`，`origin` 已指向该仓库，无需重新初始化。
2. 在本项目目录打开终端，检查待提交文件，并提交、推送代码：
   ```powershell
   git status --short
   git add .github/workflows/deploy.yml .gitignore README.md index.html package.json package-lock.json tsconfig.json vite.config.ts src
   git diff --cached --stat
   git commit -m "Fix GitHub Pages production deployment"
   git push -u origin main
   ```
   仅提交项目源代码和配置；不要把真实人员信息、业务数据、Excel/JSON 备份、`.env` 或密钥加入暂存区。`node_modules/`、`dist/`、TypeScript 构建缓存已忽略，无需上传。
3. 打开[仓库 Pages 设置](https://github.com/yijiayi1123-tech/kawuzhuguan/settings/pages)，将 `Build and deployment` → `Source` 选择为 **GitHub Actions**。
4. 在 [Actions](https://github.com/yijiayi1123-tech/kawuzhuguan/actions) 查看 **Deploy to GitHub Pages**：工作流使用 Node.js 24，执行 `npm ci` 和 `npm run build`，校验编译入口和资源路径，只上传 `dist/`，最后部署到 `github-pages` 环境。推送到 `main` 会自动触发；也可以在该工作流页面点击 **Run workflow** 手动触发。若在首次推送后才设置 Pages，可手动重新运行工作流。
5. `build` 和 `deploy` 均成功后，访问 [卡务助管管理系统](https://yijiayi1123-tech.github.io/kawuzhuguan/)。若仍显示旧页面，使用 Ctrl+F5 强制刷新。手机浏览器可直接打开同一链接。

如 GitHub 提示推送被拒绝（远端已有提交），先执行 `git fetch origin` 并检查历史、合并现有修改；不要使用强制推送覆盖远端。GitHub 登录使用 Git Credential Manager 或 SSH，不要将令牌写入代码或 remote URL。

该流程遵循 [Vite 官方 GitHub Pages 部署说明](https://vite.dev/guide/static-deploy.html#github-pages)。

### 方式二：Netlify 静态部署

1. 部署到 Netlify 根路径时，执行 `npm run build -- --base=/` 生成 dist/ 目录
2. 将 dist/ 目录上传到 Netlify（Netlify Drop 拖拽即用）
3. 或连接 Git 仓库，设置 Build Command: `npm run build -- --base=/`，Publish Directory: `dist`

### 方式三：本地运行

```bash
npm install
npm run dev
```

### 手机访问注意事项

- **数据不互通**：系统数据存储在各浏览器本地的 IndexedDB 中。电脑和手机访问同一网址时，看到的是各自设备上独立的数据，不会自动同步。
- **换设备/换网址 = 新数据库**：更换浏览器、设备或部署地址（域名/路径变化）后，本地数据不会迁移。换设备前请先在原设备「系统设置 → 数据备份与恢复」导出 JSON 备份，再到新设备导入。
- **清除浏览器数据会导致丢失**：请养成定期导出备份的习惯。

## 核心业务规则

| 参会/出勤情形 | 工时处理 |
|---|---|
| 线下参会 | 增加 2 小时（可配置） |
| 线上参会 | 0 小时 |
| 提前请假 | 0 小时，不扣分 |
| 未请假缺席 | 扣除 2 小时（可配置） |
| 值班签到 | 按实际起止时间计算 |

- 月度标准工时：40 小时（可配置）
- 标准时薪：12 元/小时（可配置）
- 金额采用整数分存储，避免浮点误差
- 理论金额差额与实际应退/应补金额明确区分
- 锁定月份保存独立快照，不受后续规则修改影响

## 项目结构

```
src/
├── components/          # 通用组件
├── layouts/             # 布局组件
├── pages/               # 页面
│   ├── Dashboard/       # 工作台
│   ├── Personnel/       # 人员管理
│   ├── Attendance/      # 考勤签到
│   ├── WorkRecords/     # 工作内容记录
│   ├── Hours/           # 工时统计
│   ├── Settlement/      # 多退少补管理
│   └── Settings/        # 系统设置
├── db/                  # IndexedDB 数据库层
├── services/            # 业务服务
│   ├── attendance/      # 考勤服务
│   ├── hours/           # 工时计算引擎
│   ├── settlement/      # 结算服务
│   ├── excel/           # Excel 导入导出
│   └── backup/          # 数据备份恢复
├── types/               # TypeScript 类型定义
├── utils/               # 工具函数
├── constants/           # 常量定义
└── styles/              # 全局样式
```

## 许可

内部使用，仅限卡务助管团队使用。

> AI生成
