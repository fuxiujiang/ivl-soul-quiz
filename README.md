# 测测你的灵魂最适合粉哪支 IVL 战队

一个纯前端的人格测试小站：25 道题，按维度打分匹配 10 支 IVL 战队 + 1 支隐藏战队，结果可生成分享图。

## 特性

- 纯静态，零依赖，双击 `index.html` 即可运行
- 移动端优先，深色电竞风视觉
- 维度加权评分 + 隐藏战队解锁规则
- 结果页一键生成分享图（Canvas）

## 本地运行

直接用浏览器打开 `index.html`，或起一个静态服务器：

```bash
python -m http.server 8000
# 然后访问 http://localhost:8000
```

## 目录结构

```
index.html        页面骨架与各屏结构
css/style.css     全部样式
js/questions.js   题库与维度定义
js/teams.js       战队数据与隐藏战队规则
js/score.js       评分算法
js/app.js         交互流程与分享图绘制
tools/            开发期脚本（模拟打分、端到端测试、配色调参），不参与线上运行
```

## 部署

托管在 GitHub Pages，推送 `main` 分支后由 Pages 直接提供静态服务。
