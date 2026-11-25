export const escape = (value) => String(value).replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

const palette = ['blue', 'green', 'purple', 'orange'];
const label = (value, x, y, style = '') => String(value).split('|').map((line, index, list) =>
  `<text class="${style}" x="${x}" y="${y + (index - (list.length - 1) / 2) * 20}">${escape(line)}</text>`).join('');
const line = (id, path, style = '') => `<path class="edge ${style}" d="${path}" marker-end="url(#arrow-${id})"/>`;
const box = (text, x, y, width = 150, tone = 0, height = 52) =>
  `<rect class="node ${palette[tone]}" x="${x}" y="${y}" width="${width}" height="${height}" rx="10"/>${label(text, x + width / 2, y + height / 2 + 5)}`;
function svg(id, title, body, width = 720, height = 160) {
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escape(title)}"><defs>
    <marker id="arrow-${id}" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path class="arrow" d="M0 0L7 3.5L0 7Z"/></marker>
    </defs>${body}</svg>`;
}
function chain(id, items, tones = []) {
  const width = 105;
  const step = 118;
  return items.map((item, i) => {
    const x = 12 + i * step;
    return box(item, x, 20, width, tones[i] ?? 0) +
      (i ? line(id, `M${x - 13} 46H${x - 2}`) : '');
  }).join('');
}
function graph(id, names, links, rows = 2) {
  const columns = Math.ceil(names.length / rows);
  const width = Math.floor(625 / columns);
  const step = 700 / columns;
  const coords = names.map((_, i) => [16 + (i % columns) * step, 14 + Math.floor(i / columns) * 112]);
  return links.map(([from, to, style = '']) => {
    const [a, b] = coords[from];
    const [c, d] = coords[to];
    if (b === d) {
      const right = c > a;
      return line(id, `M${right ? a + width : a} ${b + 26}H${right ? c - 3 : c + width + 3}`, style);
    }
    const x = a + width / 2;
    const target = c + width / 2;
    const down = d > b;
    const y = down ? b + 52 : b;
    const end = down ? d : d + 52;
    const middle = (y + end) / 2;
    return line(id, `M${x} ${y}V${middle}H${target}V${end + (down ? -3 : 3)}`, style);
  }).join('') + names.map((entry, i) => {
    const [name, tone] = Array.isArray(entry) ? entry : [entry, 0];
    return box(name, ...coords[i], width, tone);
  }).join('');
}
function wheel(id, labels, center, width = 720, height = 305) {
  const cx = width / 2;
  const cy = height / 2;
  const rx = cx - (width < 400 ? 70 : 115);
  const ry = cy - 35;
  const point = (angle) => [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)];
  const angle = (i) => -Math.PI / 2 + (i + 0.30) * Math.PI * 2 / labels.length;
  const cards = labels.map((entry, i) => {
    const pos = point(angle(i));
    const [x, y] = pos;
    const [sx, sy] = point(angle(i) + 0.12);
    const [ex, ey] = point(angle(i + 1) - 0.22);
    const w = width < 400 ? 110 : 122;
    return { arc: line(id, `M${sx} ${sy}A${rx} ${ry} 0 0 1 ${ex} ${ey}`), node: box(entry, x - w / 2, y - 22, w, i % 4, 44) };
  });
  return svg(id, center + '飞轮', cards.map((item) => item.arc).join('') +
    cards.map((item) => item.node).join('') + label(center, cx, cy + 6, 'center'), width, height);
}
function nested(id) {
  const rings = [
    [10, 10, 700, 300, '成长  ·  提炼 → 积累 → 召回 → 采用 → 验证 → 方法升级', 2],
    [38, 90, 644, 181, '目标  ·  目标 → 计划 → 成果证据 → 贡献 → 修订', 1],
    [69, 154, 582, 77, '执行  ·  计划 → 执行 → 总结 → 归档', 0]
  ];
  return svg(id, '执行、目标、成长三层闭环', rings.map(([x,y,w,h,name,tone]) =>
    `<rect class="node ${palette[tone]}" x="${x}" y="${y}" width="${w}" height="${h}" rx="17"/>` +
    label(name, 360, y + 30, 'center') + line(id, `M${x + w - 54} ${y + h - 18} H${x + 54}`)).join(''),720,322);
}
function sequence(id) {
  const names = ['用户','行动服务','反馈引擎','反馈存储'];
  const messages = [[0,1,'创建行动'],[1,2,'提供上下文'],[2,3,'检索候选'],[2,0,'返回建议与理由'],
    [0,1,'确认采用版本'],[1,3,'记录采用与行动变化'],[1,2,'总结及执行结果'],[0,2,'确认效果与依据'],[2,3,'追加验证或修订信号']];
  return svg(id, '采用和验证时序', names.map((name,i) => box(name, 17+i*177, 9, 137, i, 37) +
    `<path class="lifeline" d="M${85+i*177} 48V427"/>`).join('') + messages.map(([a,b,text],i) => {
      const y = 81 + i * 39;
      return line(id,`M${85+a*177} ${y}H${85+b*177}`) + label(text,85+(a+b)*177/2,y-9, 'minor');
    }).join(''),720,440);
}
function stairs() {
  return ['行动 · 估时和前置条件','计划 · 顺序与拆分','方法 · 跨项目复用','认知 · 目标和假设'].map((item,i) =>
    box('L' + (i+1) + ' ' + item, 12 + 76*i, 150 - 45*i, 336, i, 36)).join('');
}
export const examples = [[30,90],[30,75],[45,80],[60,65],[60,55],[55,58]];
export const ability = [[3,0,0],[7,1,0],[12,2,0],[16,3,1],[20,4,1],[23,6,2]];
export function bars(data = examples) {
  return svg('estimates','模拟计划和实际耗时，单位分钟', [0, 25, 50, 75, 100].map((value) => {
    const y = 199 - value * 1.65;
    return `<path class="gridline" d="M48 ${y}H701"/>` + label(value,22,y+4,'minor');
  }).join('') + data.map(([planned, actual], i) => {
    const x = 67 + i * (624 / data.length);
    return [planned, actual].map((value,index) => {
      const left = x + index*26;
      const h = value * 1.65;
      return `<rect class="mark ${palette[index]}" x="${left}" y="${199-h}" width="22" height="${h}" rx="4"/>` +
        label(value,left+11,193-h,'minor');
    }).join('') + label('第'+(i+1)+'次',x+23,223,'minor');
  }).join(''),720,235);
}
export function trend(data=ability) {
  return svg('capability','模拟能力积累趋势', [0,5,10,15,20,25].map((value) => {
    const y=180-value*6;
    return `<path class="gridline" d="M42 ${y}H690"/>`+label(value,22,y+4,'minor');
  }).join('') + [0,1,2].map((series) => {
    const points=data.map((row,i)=>[55+i*(610/Math.max(1,data.length-1)),180-row[series]*6]);
    return `<polyline class="series ${palette[series]}" points="${points.map(p=>p.join(',')).join(' ')}"/>`+
      points.map(([x,y])=>`<circle class="mark ${palette[series]}" cx="${x}" cy="${y}" r="5"/>`).join('');
  }).join('')+data.map((_,i)=>label('第'+(i+1)+'周',55+i*(610/Math.max(1,data.length-1)),207,'minor')).join(''),720,220);
}
const simple = (id, names, links, rows = 2, height = (rows - 1) * 112 + 83) =>
  svg(id, names.map(n=>Array.isArray(n)?n[0]:n).join('，').replaceAll('|',''),graph(id,names,links,rows),720,height);
const figures = {
  1: ['三层闭环', nested(1), '三层共享事实及证据，各自回到执行、目标与能力的决策。'],
  2: ['以经验资产为中心的反馈飞轮', wheel(2,['目标与计划','行动执行','总结归档','反馈提炼','上下文召回','实际采用','效果验证'],'经验资产库'), '验证证据回到资产，必要时提出计划修订。'],
  3: ['成果贡献与反馈复用双路径', simple(3,['归档行动',['成果证据',1],['确认贡献',1],'目标与验收','原始观察',['反馈版本',2],'未来行动',['验证与修订',3]],[[0,1],[1,2],[2,3],[0,4],[4,5],[5,6],[6,7]]), '失败仍可留下证据并产生反馈。目标验收随确认的成果贡献变化。'],
  4: ['反馈的四级影响范围', svg(4,'L1 至 L4 影响范围',stairs(),720,205), '影响范围独立于资产成熟度。'],
  5: ['资产生命周期与验证分支', simple(5,['观察','候选','可用',['待修订',3],['停用或否定',3],'采用',['正向或部分',1],['中性或负面',3]],[[0,1],[1,2],[2,3],[3,4],[2,6],[6,3],[5,6],[6,7],[7,3]]), '单次采用有独立生命周期。历史版本和正反证据保留。'],
  6: ['固定反馈介入点', svg(6,'从创建目标到周期复盘的反馈介入点',chain(6,['创建目标','制定计划','创建行动','开始执行','总结归档','周期复盘'],[0,0,0,0,1,2])+label('召回历史方案 · 估时与拆分 · 工作方法 · 验证与提炼 · 计划修订',360,109),720,137), '证据不足或无匹配时保持安静。'],
  7: ['采用与效果验证时序', sequence(7), '采用保存实际用法与版本，验证在执行之后独立追加。'],
  8: ['从原始案例到自动化能力', svg(8,'M0 至 M4 成熟度',chain(8,['M0 原始案例','M1 单条经验','M2 验证方法','M3 流程模板','M4 自动化'],[0,3,1,2,2]),610,100), '升级由证据、可迁移范围和维护成本决定。'],
  9: ['反馈引擎与工作界面', simple(9,['目标与计划','行动工作台','日程与复盘','Feedback Lab',['Feedback Engine',2],'总结归档','成果与贡献','改进仪表盘'],[[0,4],[1,5],[5,4],[2,6],[4,5],[5,6],[6,7],[3,7],[4,0]]), '日常入口嵌入在创建、执行和归档中，Lab 提供管理。'],
  10: ['目标树、行动流和反馈飞轮', simple(10,['目标树 · 为什么','行动流 · 做什么',['反馈 · 怎样改进',2],'目标 → 计划','计划 → 执行','采用 → 验证'],[[0,3],[1,4],[2,5],[3,4],[4,5]]), '导航纵向，行动横向，经验通过未来执行循环。'],
  11: ['工作台布局', svg(11,'左侧目标树、中间四列看板、右侧上下文与下方详情',box('目标树|目标与计划',12,18,122,0,139)+box('行动看板',145,18,408,0,31)+
    ['计划','执行','总结','归档'].map((x,i)=>box(x,151+i*100,61,92,i===3?1:0,96)).join('')+box('上下文反馈|相关经验与采用',564,18,145,2,139)+box('当前行动详情与变更记录',145,173,564,0,45),720,233), '窄屏时反馈随所选行动详情排列。'],
  12: ['目标与计划演进时间线', svg(12,'计划初稿到实验驱动版本',chain(12,['初始计划','阅读难验证','最小实验','有效证据','版本审议','计划 V2'],[0,3,0,1,2,2]),720,100), '保留修改前、修改后和证据快照。'],
  13: ['经验成熟度看板', simple(13,['候选经验','试用验证',['成熟方法',1],['固化能力',2],'验收标准','45 分钟拆分','核心调用路径','源码阅读流程'],[[0,4],[1,5],[2,6],[3,7]]), '管理分组可调整，成熟度升级须确认依据。'],
  14: ['经验谱系与版本演进', simple(14,['SelectionDAG','GlobalISel','Yosys 样本',['经验 V1',2],['经验 V2',2],['工作流程',1],['自动化导图',2]],[[0,3],[1,3],[2,4],[3,4],[4,5],[5,6]],3), '来源、旧版本与衍生资产按局部关系查阅。'],
  15: ['四种持续改进飞轮', '<div class="wheel-grid">'+[
    ['效率',['执行记录','发现耗时问题','优化执行','降低成本']],['知识',['解决问题','沉淀知识','跨项目复用','加速积累']],
    ['计划',['制定计划','发现偏差','优化估时','提高准确性']],['自动化',['重复行动','识别模式','提炼自动化','释放时间']]
  ].map(([title,values],i)=>wheel('15-'+i,values,title,340,230)).join('')+'</div>', '四种飞轮共享底层反馈资产，优先验证计划准确性。'],
  16: ['六次计划与实际耗时', bars(), '模拟数据，单位分钟。蓝色为计划，绿色为实际。前三次平均绝对误差为 46.7 分钟，后三次为 4.3 分钟。近期同类任务可参考约 60 分钟。'],
  17: ['持续改进仪表盘与能力积累', trend(), '模拟数据。蓝色为经验资产，绿色为成熟方法，紫色为自动化能力。原型 I 还可查看采用、验证和待处理。'],
  18: ['核心实体关系', simple(18,['Action','Session / Outcome','Contribution','Goal / Plan','Observation',['Feedback / 版本',2],['Application',2],['Validation',1],'Evidence',['Playbook',2]],[[0,1],[1,2],[2,3],[0,5],[4,5],[5,6],[6,7],[6,9],[8,5],[8,7]],3), '采用引用不可变版本，验证引用采用与证据。'],
  19: ['Feedback Engine 模块架构', simple(19,['Event Core','Extractor',['Store',2],'Matcher','Injector','Evaluator','Distiller','Advisor','Analytics'],[[0,1],[1,2],[2,3],[3,4],[4,5],[5,2],[2,6],[2,7],[2,8]],3), '模块是本地职责，先沿用命令事务和 SQLite。'],
  20: ['MVP 最小反馈飞轮', wheel(20,['行动归档','手工提炼','创建相似行动','规则召回','确认采用','执行与验证','回写证据'],'P0 闭环'), '在原行动路径内产生、应用和验证经验。']
};

export function figure(id) {
  const [title, markup, caption] = figures[id];
  return `<figure class="figure" data-figure="${id}"><h3><span class="index">图 ${String(id).padStart(2,'0')}</span>${title}</h3><div class="diagram" tabindex="0">${markup}</div><figcaption>${caption}</figcaption></figure>`;
}
