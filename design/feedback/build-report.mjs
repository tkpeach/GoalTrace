import { readFile, writeFile } from 'node:fs/promises';
import { ability, escape, examples, figure } from './report-figures.mjs';

const files = ['feedback-engine','feedback-interaction','feedback-data-model','feedback-roadmap'];
const read = (file) => readFile(new URL(file, import.meta.url), 'utf8');
const [css, demo, ...docs] = await Promise.all([
  read('report.css'), read('report-demo.js'), ...files.map((file) => read(file + '.md'))
]);

function inline(line) {
  return escape(line).replace(/`([^`]+)`/g,'<code>$1</code>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, text, url) =>
      url.startsWith('https://') || url.startsWith('../') ? `<a href="${url}">${text}</a>` : text);
}
function markdown(source) {
  return source.trim().split(/\n\n+/).map((paragraph) => {
    const lines = paragraph.split('\n');
    if (lines[0].startsWith('# ')) return '';
    if (lines[0].startsWith('## ')) return `<h3>${inline(lines[0].slice(3))}</h3>${lines.length > 1 ? `<p>${inline(lines.slice(1).join(' '))}</p>` : ''}`;
    if (!lines[0].startsWith('|')) return `<p>${inline(lines.join(' '))}</p>`;
    const row = (line, cell) => '<tr>' + line.split('|').slice(1,-1).map((value) => `<${cell}>${inline(value.trim())}</${cell}>`).join('') + '</tr>';
    return `<div class="table-scroll"><table><thead>${row(lines[0], 'th')}</thead><tbody>${lines.slice(2).map(line=>row(line,'td')).join('')}</tbody></table></div>`;
  }).join('\n');
}
const figures = (...ids) => `<div class="figures">${ids.map(figure).join('')}</div>`;
const spec = (index, title) => `<details class="spec"><summary>${title}</summary>${markdown(docs[index])}</details>`;
const slot = (key, title, letter, wide = false) =>
  `<article class="demo${wide ? ' wide' : ''}" id="demo-${key.toLowerCase()}"><h3><span class="index">原型 ${letter}</span>${title}</h3><div data-demo="${key}"></div></article>`;
const section = (id, index, title, summary, body) =>
  `<section class="report-section" id="${id}"><header class="section-head"><h2><span class="index">${index}</span>${title}</h2><p>${summary}</p></header>${body}</section>`;
const sample = JSON.stringify({ examples, ability });
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>GoalTrace 持续改进子系统设计报告</title><style>${css}</style></head>
<body>
<header class="cover"><div class="cover-inner"><div>
  <div class="brand">GOALTRACE / FEEDBACK ENGINE</div><h1>持续改进子系统<br>设计报告</h1>
  <p>把已归档行动中的发现变成可复用经验。在相似行动中采用，再用新的执行证据修正经验与计划。</p>
  <a class="cta" href="#demo-a">体验一轮反馈闭环</a>
</div><div class="cover-facts">
  <div><strong>执行</strong><span>行动有结果、有依据、可归档</span></div>
  <div><strong>目标</strong><span>用可追溯的成果和证据校准计划</span></div>
  <div><strong>成长</strong><span>用实际采用、验证和修订积累能力</span></div>
</div></div></header>
<nav class="toc" aria-label="报告目录"><div class="nav-inner">
<a href="#core">核心机制</a><a href="#assets">反馈资产</a><a href="#workflow">工作流程与原型</a>
<a href="#lab">Feedback Lab</a><a href="#effects">改进效果</a><a href="#architecture">数据与架构</a><a href="#roadmap">实施路线</a>
</div></nav>
<main>
<p class="mobile-diagram-hint muted">图示可横向滚动。原型中的按钮和选择框可替代拖动。</p>
${section('core','01','三层闭环与双路径','执行结果进入目标和成长闭环。目标接受成果贡献，未来行动采用经验。', figures(1,2,3) + spec(0,'阅读完整反馈机制'))}
${section('assets','02','反馈资产','将事实、假设、建议、采用和验证分别记录，同时保留版本和适用条件。', figures(4,5,8,14))}
${section('workflow','03','工作流程与交互原型','日常反馈嵌入创建、执行和归档。所有原型使用模拟数据，在同一页面会话共享状态。', figures(6,7,9,10,11,12) +
`<div class="controls"><button data-act="reset">重置演示</button></div>
<p id="demo-live" class="live" aria-live="polite"></p>
<nav class="demo-nav" aria-label="原型索引"><a href="#demo-a">A 工作台</a><a href="#demo-b">B 反馈详情</a><a href="#demo-c">C 创建行动</a><a href="#demo-d">D 行动详情</a><a href="#demo-e">E 归档</a><a href="#demo-f">F 演进</a><a href="#demo-g">G 实验室</a><a href="#demo-h">H 关系</a><a href="#demo-i">I 仪表盘</a></nav>
<div class="demo-grid">${slot('A','反馈增强工作台','A',true)}${slot('C','创建行动与召回','C')}${slot('D','行动详情','D')}${slot('E','总结归档','E')}${slot('F','目标与计划演进','F')}</div>` + spec(1,'阅读完整界面与交互设计'))}
${section('lab','04','Feedback Lab','用资产列表、成熟度、谱系和待办管理长期经验。', figures(13) +
`<div class="demo-grid">${slot('G','反馈管理','G',true)}${slot('B','反馈详情','B')}${slot('H','成果与反馈局部关系','H')}</div>`)}
${section('effects','05','持续改进效果','统计首先关注可比情境中的估时偏差和效果证据。图表和仪表盘样本均为模拟数据。', figures(15,16,17) + `<div class="demo-grid">${slot('I','持续改进仪表盘','I',true)}</div>`)}
${section('architecture','06','数据与技术架构','初期沿用本机工作区事务。事实、反馈版本、实际采用和验证由不同记录表达。', figures(18,19) + spec(2,'阅读实体、事件和技术细节'))}
${section('roadmap','07','实施与验收','先完成嵌入式最小闭环，再扩展管理和分析。', figures(20) + spec(3,'阅读实施阶段、八项验收及待决定事项'))}
</main>
<footer>演示数据保存在当前页面内存。刷新或重置即可恢复。详细规范可在各节展开阅读。</footer>
<dialog id="session-dialog" aria-labelledby="dialog-title"><div id="dialog-content"></div></dialog>
<script type="application/json" id="scenario-samples">${sample}</script>
<script>${demo}</script>
</body></html>`;
await writeFile(new URL('feedback-design.html', import.meta.url), html);
