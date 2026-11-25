(() => {
  const labels = { plan: '计划', doing: '执行', review: '总结', archive: '归档' };
  const effects = { positive:'有明显帮助', partial:'部分有效', neutral:'没有明显影响',
    negative:'产生负面影响', unknown:'无法判断', pending:'未验证', later:'稍后验证' };
  const types = { read:'源码阅读', build:'实现与实验', simple:'普通事务' };
  const samples = JSON.parse(document.querySelector('#scenario-samples').textContent);
  const dialog = document.querySelector('#session-dialog');
  const panes = Object.fromEntries([...document.querySelectorAll('[data-demo]')].map(node => [node.dataset.demo,node]));
  const planNames = { arm:'指令选择', abi:'ABI 学习', tools:'代码工具' };
  const goalNames = { arm:'ARM64 后端', abi:'理解平台约定', tools:'跨项目工具箱' };
  const goalDescription = { arm:'验证后端代码生成能力', abi:'理解调用规范与原理', tools:'把有效方法沉淀为可复用能力' };
  const escaped = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  })[char]);
  const button = (label, act, id = '', type = '') =>
    `<button type="button" class="${type}" data-act="${act}" data-id="${escaped(id)}">${escaped(label)}</button>`;
  const badge = (label, tone = '') => `<span class="badge ${tone}">${escaped(label)}</span>`;
  const field = (label, name, value = '', required = false) =>
    `<label class="field">${label}<input name="${name}" value="${escaped(value)}" ${required ? 'required' : ''}></label>`;
  const area = (label, name, value = '', required = false) =>
    `<label class="field">${label}<textarea name="${name}" ${required ? 'required' : ''}>${escaped(value)}</textarea></label>`;
  const select = (label, name, options, value) => `<label class="field">${label}<select name="${name}">${Object.entries(options)
    .map(([key,title]) => `<option value="${escaped(key)}"${key === value ? ' selected' : ''}>${escaped(title)}</option>`).join('')}</select></label>`;
  const list = items => items.length ? `<ul class="meta-list">${items.map(item => `<li>${escaped(item)}</li>`).join('')}</ul>` : '';
  const set = (key, markup) => { panes[key].innerHTML = markup; };
  const speak = (text, local) => {
    document.querySelector('#demo-live').textContent = text;
    const box = local && panes[local].querySelector('[data-local-feedback]');
    if (box) box.textContent = text;
  };

  function initial() {
    const actions = [
      {id:'global',title:'学习 GlobalISel 源码',plan:'arm',type:'read',state:'plan',minutes:30,steps:['阅读关键源码','完成原定学习目标']},
      {id:'add',title:'实现 add 指令选择',plan:'arm',type:'build',state:'doing',minutes:45,steps:['实现选择规则','运行测试']},
      {id:'bound',title:'补充立即数边界测试',plan:'arm',type:'build',state:'review',minutes:25,steps:['确定边界输入','运行边界测试']},
      {id:'abi',title:'理解 AArch64 ABI',plan:'abi',type:'read',state:'plan',minutes:30,steps:['阅读调用约定','核对示例']},
      {id:'source',title:'SelectionDAG 源码阅读',plan:'arm',type:'read',state:'archive',minutes:30,steps:['阅读源码'],
        result:'实际花费 90 分钟，整理了入口及调用关系记录。', outcome:'关键入口笔记', actual:90}
    ];
    const assets = [
      {id:'chain',title:'先建立调用链，再深入阅读源码',status:'已验证',maturity:'M2',used:3,positive:3,negative:0,
        type:'read',scope:'L3 方法',source:'SelectionDAG 源码阅读',sourceId:'source',fact:'计划 30 分钟，实际 90 分钟。',observed:'大部分额外时间耗在理解调用关系。',hypothesis:'缺少整体调用链增加上下文切换。',
        applies:'陌生复杂系统、源码阅读',exclude:'简单局部代码阅读',effect:'增加入口定位和关键调用路径两步',steps:['定位入口','建立关键调用路径']},
      {id:'boundary',title:'45分钟作为单次源码阅读的时间边界',status:'验证中',maturity:'M1',used:2,positive:1,negative:0,
        type:'read',scope:'L1 行动',source:'阶段源码复盘',fact:'两次任务使用 45 分钟时段。',hypothesis:'限时可以减少无边界的探索。',applies:'有明确阅读范围的任务',exclude:'需要长时调试',effect:'把时段调整为 45 分钟',minutes:45},
      {id:'criteria',title:'确定验收标准后再开始实现',status:'待验证',maturity:'M1',used:0,positive:0,negative:0,
        type:'build',scope:'L2 计划',source:'立即数边界测试',sourceId:'bound',fact:'先实现后补验收导致边界返工。',hypothesis:'前置验收可减少返工。',applies:'有明确结果的实现任务',exclude:'早期探索',effect:'在实现前增加验收标准步骤',steps:['列出验收标准']},
      {id:'playbook',title:'复杂系统源码阅读工作流程',status:'已固化',maturity:'M3',used:8,positive:6,negative:0,
        type:'reference',scope:'L3 方法',source:'核心调用路径 V2',fact:'多个项目采用了精简流程。',applies:'陌生复杂系统',exclude:'局部修复',effect:'采用工作流程'},
      {id:'full',title:'所有源码阅读统一生成完整调用图',status:'已修订',maturity:'M1',used:3,positive:1,negative:2,
        type:'reference',scope:'L3 方法',source:'Yosys 阅读验证',fact:'完整图两次引入大量无关信息。',applies:'只保留历史用法',exclude:'复杂系统的无关模块',effect:'历史经验'},
      {id:'estimate',title:'相似阅读任务建议安排60分钟',status:'验证中',maturity:'M1',used:0,positive:0,negative:0,
        type:'read',scope:'L1 行动',source:'近期相似行动',fact:'最近三次实际耗时 65、55、58 分钟。',hypothesis:'按近期可比样本估时更贴近执行。',applies:'复杂系统、首次阅读',exclude:'已有熟悉模块',effect:'将计划时段改为约 60 分钟',minutes:60}
    ].map(item => ({...item,recommended:item.used+1,v:1,versions:[]}));
    return {
      serial:0, actions, assets, selected:'global', focusFeedback:'chain', applications:[], validations:[], offers:[], ignored:[],
      plan:'arm', evolutionKind:'plan', reviewPeriod:'day', filterPlan:'all', archive:{}, period:'all', chartType:'all', relation:'action', relationVersion:'current',
      create:{title:'学习 GlobalISel 源码',type:'read',plan:'arm',minutes:'30',choices:[],session:0},
      lab:{status:'all', maturity:'all', type:'all', goal:'all', pending:'all', tab:'list'},
      proposal:null, revisions:[], ledger:[], modal:null
    };
  }
  let state = initial();
  const actionFor = id => state.actions.find(item => item.id === id);
  const feedbackFor = id => state.assets.find(item => item.id === id);
  const action = () => actionFor(state.selected);
  const asset = () => feedbackFor(state.focusFeedback);
  const usedBy = id => state.applications.filter(item => item.action === id);
  const checksFor = id => state.validations.filter(item => item.application === id);
  const latestEffect = id => checksFor(id).at(-1);
  const archivedDraft = id => state.archive[id] ??= { result:'', outcome:'', actual:'', evidence:'', next:'', feedback:'', reason:'', contribution:'none', evaluation:{} };
  function matches(item) {
    if (!item || item.type === 'simple') return [];
    return state.assets.filter(f => f.type === item.type && !['停用','已修订'].includes(f.status) &&
      !state.ignored.includes(item.id + ':' + f.id)).sort((a,b) => {
      const score = f => {
        const current = state.validations.filter(v => v.feedback === f.id && v.v === f.v).map(v => v.effect);
        const initial = f.v === 1 ? f.positive - f.negative * 3 : 0;
        return initial + (f.status === '已验证' ? 4 : 0) + current.filter(x=>x==='positive').length
          - current.filter(x=>x==='negative').length * 3;
      };
      return score(b) - score(a) || state.assets.indexOf(b) - state.assets.indexOf(a);
    }).slice(0,3);
  }
  function markOffered(context, workType, candidates) {
    for (const f of candidates) {
      if (state.offers.some(row => row.context === context && row.feedback === f.id)) continue;
      state.offers.push({context,type:workType,feedback:f.id});
    }
  }
  function suggestions(item) {
    const applied = new Set(usedBy(item.id).map(row => row.feedback));
    return matches(item).filter(f => !applied.has(f.id));
  }
  function result(side, selected) {
    const steps = [...new Set([...selected.flatMap(f=>f.steps ?? []),...side.steps])];
    return { steps, minutes: selected.findLast(f => f.minutes)?.minutes ?? side.minutes };
  }
  function apply(item, f, mode, adjustment) {
    if (!item || !f || usedBy(item.id).some(row => row.feedback === f.id)) return false;
    const before = {steps:[...item.steps], minutes:item.minutes};
    const after = adjustment ?? result(item,[f]);
    item.steps = after.steps;
    item.minutes = after.minutes;
    state.applications.push({id:'application-'+ ++state.serial, action:item.id, plan:item.plan,
      feedback:f.id,v:f.v,title:f.title,week:6,source:f.source,applies:f.applies,reason:'匹配 '+(types[item.type] ?? '当前场景')+' 及适用条件',
      before,after,mode:mode || f.effect});
    return true;
  }
  function recordEffect(app, effect, evidence) {
    if (!effects[effect] || effect === 'pending') return;
    state.validations.push({application:app.id, feedback:app.feedback, effect, evidence, v:app.v, plan:app.plan, week:6});
  }
  function feedbackTotals(f) {
    const applied = state.applications.filter(row=>row.feedback === f.id);
    const latest = applied.map(row=>latestEffect(row.id)?.effect ?? 'pending');
    return { used:f.used+applied.length, positive:f.positive+latest.filter(x=>x==='positive').length,
      negative:f.negative+latest.filter(x=>x==='negative').length,
      partial:latest.filter(x=>x==='partial').length, neutral:latest.filter(x=>x==='neutral').length,
      unknown:latest.filter(x=>x==='unknown').length, waiting:latest.filter(x=>['pending','later'].includes(x)).length };
  }
  const formText = (title, content, submit) =>
    `<form id="dialog-form"><h3 id="dialog-title">${title}</h3>${content}<p id="dialog-error" class="live" aria-live="polite"></p><div class="controls"><button class="primary" type="submit">${submit}</button>${button('取消','close')}</div></form>`;
  function popup(mode, title, content, confirm, payload) {
    state.modal = {mode,...payload};
    document.querySelector('#dialog-content').innerHTML = formText(title,content,confirm);
    dialog.showModal();
  }
  function viewFeedback(id) {
    state.focusFeedback = id;
    renderB();
    const title = document.querySelector('#demo-b h3');
    title.tabIndex = -1;
    title.focus();
  }
  function renderA() {
    const current = action();
    const tree = Object.keys(planNames).map(key=>`<div><div class="drop-target" data-drop="goal" data-id="${key}">
      ${button(goalNames[key],'chooseGoal',key,'tree-goal')}</div>
      <div class="drop-target" data-drop="plan" data-id="${key}">${button(planNames[key],'scope',key)}</div></div>`).join('');
    const board = Object.entries(labels).map(([status,title])=>`<section class="lane drop-target" data-drop="lane" data-state="${status}">
      <h4>${title}</h4>${state.actions.filter(item=>item.state===status && (state.filterPlan==='all' || item.plan===state.filterPlan)).map(item=>{
        const apps=usedBy(item.id);
        const waiting=apps.filter(row=>!latestEffect(row.id) || latestEffect(row.id).effect==='later').length;
        return `<article class="demo-card drop-target" draggable="true" data-drag="action" data-drop="action" data-id="${item.id}" data-selected="${current.id===item.id}">
          ${button(item.title,'chooseAction',item.id,'link')}
          <div class="badges">${apps.length ? badge('已采用 '+apps.length) : ''}${waiting ? badge('待验证 '+waiting,'warn') : ''}</div>
          </article>`;
      }).join('')}</section>`).join('');
    const offers = current.state === 'archive' ? [] : suggestions(current);
    markOffered('action:'+current.id,current.type,offers);
    const rec = offers.map(f=>`<div class="demo-card" draggable="true" data-drag="feedback" data-id="${f.id}">
      ${button(f.title,'viewFeedback',f.id,'link')}<p class="muted">匹配 ${types[current.type]} · ${escaped(f.status)}</p>
      <p>${escaped(f.effect)}</p><details><summary>来源与适用条件</summary><p>${escaped(f.source)} · ${escaped(f.applies)}</p></details>
      <div class="controls">${button('采用','apply',f.id,'primary')}${button('忽略','ignore',f.id)}${button('提出修订','propose',f.id)}</div>
      </div>`).join('');
    set('A',`<div class="demo-shell${rec ? ' has-feedback' : ''}"><aside class="demo-tree"><h4>目标与具体计划</h4>${button('全部行动','scope','all')}${tree}</aside>
      <div><p>${escaped(current.title)} · ${labels[current.state]}</p><div class="board">${board}</div>
      <div class="controls">${select('移动到','boardState',labels,current.state)}${button('查看行动详情','go','d')}</div></div>
      ${rec ? '<aside class="demo-context"><h4>相关经验</h4>'+rec+'</aside>' : ''}</div><p class="live" data-local-feedback aria-live="polite"></p>`);
  }
  function renderB() {
    const f = asset();
    const totals = feedbackTotals(f);
    const apps = state.applications.filter(app => app.feedback===f.id);
    set('B', `<h4>${escaped(f.title)}</h4><div class="badges">${badge(f.status)}${badge(f.maturity)}${badge('V'+f.v)}${badge(f.scope)}</div>
      <dl><dt>核心建议</dt><dd>${escaped(f.title)}。采用时${escaped(f.effect)}。</dd><dt>原始事实与观察</dt><dd>${escaped(f.fact)} ${escaped(f.observed)}</dd>
      <dt>原因假设</dt><dd>${escaped(f.hypothesis || '待验证')}</dd><dt>来源与适用条件</dt><dd>${escaped(f.source)} · ${escaped(f.applies)}</dd><dt>排除条件</dt><dd>${escaped(f.exclude || '待补充')}</dd>
      <dt>已知证据</dt><dd>推荐 ${f.recommended + state.offers.filter(row=>row.feedback===f.id).length} · 采用 ${totals.used} · 正向 ${totals.positive} · 负向 ${totals.negative} · 待验证 ${totals.waiting}</dd></dl>
      <details><summary>采用及验证记录</summary>${list(apps.map(app=>`${actionFor(app.action)?.title} · ${planNames[app.plan]} · V${app.v} · ${app.mode} · ${effects[latestEffect(app.id)?.effect ?? 'pending']}`))}
      ${list(state.validations.filter(row=>row.feedback===f.id).map(row=>`V${row.v} · ${effects[row.effect]} · ${row.evidence || '无补充证据'}`))}
      <p class="muted">初始正反样本为模拟汇总，互动产生的记录在这里追加。</p></details>
      <details><summary>历史版本</summary>${list(f.versions.map(v=>`V${v.v} · ${v.title} · ${v.applies} · 变更依据 ${v.why}`)) || '<p>目前只有当前版本。</p>'}</details>
      <div class="controls">${button('查看局部关系','relation','feedback')}</div>`);
  }
  function createBase() {
    const config = state.create;
    return {type:config.type,minutes:Number(config.minutes)||30,steps:['执行原计划','回顾实际结果']};
  }
  function createPreview() {
    const base=createBase();
    const selected=matches(base).filter(item=>state.create.choices.includes(item.id));
    const after=result(base,selected);
    return `<strong>${base.minutes} → ${after.minutes} 分钟</strong>${list(after.steps)}
      <p>将记录 ${selected.length} 次采用，归档时可验证。${selected.length ? ' 所选经验分别保留版本及效果。' : ''}</p>`;
  }
  function renderC() {
    const config = state.create;
    const candidates=matches(createBase());
    markOffered('create:'+config.session,config.type,candidates);
    set('C', `<form id="create-form">
      ${field('行动名称','createTitle',config.title,true)}
      ${select('工作类型','createType',types,config.type)}
      ${select('所属计划','createPlan',planNames,config.plan)}
      <label class="field">计划耗时（分钟）<input type="number" name="createMinutes" min="1" max="480" value="${escaped(config.minutes)}" required></label>
      ${candidates.length ? `<fieldset><legend>可采用的经验</legend>${candidates.map(f=>`<label class="field"><span><input type="checkbox" name="createChoice" value="${f.id}" ${config.choices.includes(f.id)?'checked':''}> ${escaped(f.title)}</span>
        <small>类型匹配 · ${escaped(f.source)} · ${escaped(f.status)}</small></label>`).join('')}</fieldset>` : ''}
      <div data-create-preview class="insight">${createPreview()}</div>
      <p class="live" data-local-feedback aria-live="polite"></p>
      <div class="controls"><button type="submit" class="primary">创建演示行动</button></div></form>`);
  }
  function renderD() {
    const a=action();
    const apps=usedBy(a.id);
    set('D',`<h4>${escaped(a.title)}</h4><p>${goalNames[a.plan]} / ${planNames[a.plan]} · ${labels[a.state]} · ${a.minutes} 分钟计划</p>
      <div class="badges">${badge('已采用 '+apps.length)}${badge('待验证 '+apps.filter(x=>!latestEffect(x.id) || latestEffect(x.id).effect==='later').length,'warn')}</div>
      ${apps.map(app=>`<details class="demo-card"><summary>${escaped(app.title)} · V${app.v}</summary>
        <dl><dt>来源和推荐理由</dt><dd>${escaped(app.source)} · ${escaped(app.reason)}</dd>
        <dt>适用条件</dt><dd>${escaped(app.applies)}</dd><dt>实际采用</dt><dd>${escaped(app.mode)}</dd>
        <dt>变更前</dt><dd>${app.before.minutes} 分钟 · ${escaped(app.before.steps.join('、'))}</dd>
        <dt>变更后</dt><dd>${app.after.minutes} 分钟 · ${escaped(app.after.steps.join('、'))}</dd>
        <dt>验证</dt><dd>${effects[latestEffect(app.id)?.effect ?? 'pending']}</dd></dl></details>`).join('')}
      <h4>实际执行步骤</h4>${list(a.steps)}
      ${a.lastReason ? '<p class="muted">最近状态理由 · '+escaped(a.lastReason)+'</p>' : ''}
      <div class="controls">${button('进入总结归档','go','e')}</div>`);
  }
  function previewArchive(a, draft) {
    const counts=Object.values(draft.evaluation).filter(item=>item.effect && item.effect!=='pending' && item.effect!=='later').length;
    return [a.state==='archive'?'保留已归档行动':'保存行动与实际结果',
      draft.outcome?'记录成果证据':'不新增成果', draft.contribution==='accepted' && draft.outcome?'确认验收贡献':'验收进度保持',
      counts ? '增加 '+counts+' 条评价' : '无新增效果评价',draft.feedback?'提炼反馈候选':'不增加反馈记录',
      draft.next?'生成后续安排':'无后续安排',Object.values(draft.evaluation).some(x=>x.effect==='negative'||x.effect==='partial')?'登记反向或部分有效的修订候选':'无新修订候选'].join(' · ');
  }
  function renderE() {
    const a=action();
    const draft=archivedDraft(a.id);
    const apps=usedBy(a.id);
    set('E',`<h4>${escaped(a.title)}</h4><p>计划 ${a.minutes} 分钟${a.actual ? ' · 实际 '+a.actual+' 分钟' : ''}</p>
      <form id="archive-form">
        ${a.state==='archive' ? '<p class="muted">'+escaped(a.result)+'</p>' : `${area('实际结果','archiveResult',draft.result,true)}${field('归档理由','archiveReason',draft.reason,true)}`}
        <label class="field">实际耗时（分钟，可选）<input type="number" name="archiveActual" min="1" max="480" value="${escaped(draft.actual)}"></label>
        ${field('成果或失败证据（可选）','archiveOutcome',draft.outcome)}
        ${field('成果证据引用（可选）','archiveEvidence',draft.evidence)}
        ${select('目标贡献','archiveContribution',{none:'保持验收指标',accepted:'确认推进验收'},draft.contribution)}
        ${apps.map(app=>{ const entry=draft.evaluation[app.id] ?? {}; const prior=latestEffect(app.id);
          return `<fieldset><legend>${escaped(app.title)} · V${app.v}${prior ? ' · 已记录 '+effects[prior.effect] : ''}</legend>
            ${select('效果','eval:'+app.id,effects,entry.effect ?? 'pending')}${field('验证依据','evidence:'+app.id,entry.evidence ?? '')}</fieldset>`;
        }).join('')}
        ${field('新反馈建议（可选）','archiveFeedback',draft.feedback)}
        ${field('后续安排或计划调整依据（可选）','archiveNext',draft.next)}
        <p class="insight" data-archive-preview>${escaped(previewArchive(a,draft))}</p>
        <p class="live" data-local-feedback aria-live="polite"></p>
        <div class="controls"><button type="submit" class="primary">${a.state==='archive'?'保存后续反馈':'确认归档'}</button>
        ${a.state==='archive' ? '' : '<button type="submit" name="quick">快速归档</button>'}</div>
      </form>`);
  }
  const initialPlan = (plan,kind) => kind==='goal' ? goalDescription[plan] : '阅读源码并形成记录';
  const accepted = (plan,kind) => state.revisions.filter(row=>row.plan===plan&&row.kind===kind&&row.decision==='接受').at(-1);
  function renderF() {
    const planned = state.plan;
    const kind = state.evolutionKind;
    const related = state.revisions.filter(row=>row.plan===planned&&row.kind===kind);
    const last = accepted(planned,kind);
    const candidate=state.proposal;
    const pending = candidate && candidate.plan===planned && candidate.kind===kind;
    const initial=initialPlan(planned,kind);
    const node=kind==='goal'?'目标':'计划';
    const current = action();
    const estimate = feedbackFor('estimate');
    const timeSimilar = current.type==='read' && current.state!=='archive' && estimate.status!=='停用';
    const alreadyEstimated = usedBy(current.id).some(row=>row.feedback==='estimate');
    const occurrences = state.actions.filter(item=>item.state==='archive');
    const deviation = occurrences.filter(item=>item.actual).map(item=>item.title+' · 计划 '+item.minutes+' 分钟 / 实际 '+item.actual+' 分钟');
    const review = state.reviewPeriod==='day' ? deviation : [
      '本轮模拟已归档 '+occurrences.length+' 项行动。',
      '已记录 '+state.validations.filter(row=>row.effect==='negative').length+' 条负向评价，供复盘核对。',
      ...deviation
    ];
    set('F',`${select('演进对象类型','evolutionKind',{plan:'具体计划',goal:'目标'},kind)}
      ${select('查看与修订'+node,'evolutionPlan',kind==='goal'?goalNames:planNames,planned)}
      <p>初始${node} V1 · ${initial}</p><p>当前 V${(last?.v ?? 1)} · ${escaped(last?.after ?? initial)}</p>
      <h4>关键结果与证据</h4>${list(state.actions.filter(row=>row.plan===planned&&row.outcome).map(row=>
        row.outcome + (row.outcomeEvidence ? ' · ' + row.outcomeEvidence : '') + (row.contribution==='accepted' ? ' · 已确认验收贡献' : ' · 验收进度保持')))}
      <h4>演进时间线</h4>${list(['起点 · V1 · '+initial,...related.map((row,i)=>`演示事件 ${i+1} · ${row.decision} · ${row.feedback} · ${row.before} → ${row.after}`)])}
      ${pending ? `<div class="insight"><h4>${node}修订建议</h4><p>依据 · ${escaped(candidate.feedback)} / ${escaped(candidate.evidence)}</p>
        <p>修改前 · ${escaped(candidate.before)}</p><p>修改后 · ${escaped(candidate.after)}</p>
        <div class="controls">${button('接受','decide','接受','primary')}${button('拒绝','decide','拒绝')}${button('延后','decide','延后')}</div></div>`
        : '<p class="muted">从工作台选择「提出修订」，可在这里审阅依据和差异。</p>'}
      <div class="insight"><h4>日程参考与周期复盘</h4>
        <p>${escaped(current.title)} · 当前安排 ${current.minutes} 分钟</p>
        ${timeSimilar ? '<p>模拟相似记录近期实际 55 至 65 分钟。可预览约 60 分钟的调整。</p>' :
          '<p>当前没有可直接采用的估时建议。</p>'}
        ${timeSimilar && !alreadyEstimated ? button('预览估时建议','apply','estimate') : ''}
        ${select('复盘范围','reviewPeriod',{day:'每日复盘',week:'每周或阶段复盘'},state.reviewPeriod)}
        ${list(review)}</div>`);
  }
  function renderG() {
    const lab=state.lab;
    const statuses=['待验证','验证中','已验证','已固化','待修订','已修订','停用'];
    const maturity=['M0','M1','M2','M3','M4'];
    const all=(values)=>Object.fromEntries([['all','全部'],...values.map(value=>[value,value])]);
    const pending = f => { const t=feedbackTotals(f); return t.waiting || t.negative || t.partial || ['待修订','待验证'].includes(f.status); };
    const result=state.assets.filter(f=>(lab.status==='all'||lab.status===f.status)&&(lab.maturity==='all'||lab.maturity===f.maturity)
      && (lab.type==='all'||lab.type===f.type) && (lab.goal==='all'||actionFor(f.sourceId)?.plan===lab.goal || state.applications.some(app=>app.feedback===f.id&&app.plan===lab.goal))
      && (lab.pending==='all'||pending(f)));
    const item = f => { const t=feedbackTotals(f);
      return `<div class="demo-card">${button(f.title,'viewFeedback',f.id,'link')}<div class="badges">${badge(f.status)}${badge(f.maturity)}
        ${badge('采用 '+t.used)}${badge('正向 '+t.positive,'ok')}${badge('负向 '+t.negative,'warn')}${badge('待验证 '+t.waiting)}</div>
        <div class="controls">${button('验证证据','viewFeedback',f.id)}${button('修订','assetEdit',f.id)}${button('停用','suspend',f.id)}${button('升级','promote',f.id)}</div></div>`;
    };
    const columns=['候选经验','试用验证','成熟方法','固化能力'];
    const group = f => f.maturity==='M3'||f.maturity==='M4' ? 3 : f.maturity==='M2' ? 2 : f.status==='验证中' ? 1 : 0;
    const shown = lab.tab==='pending' ? result.filter(pending) : result;
    set('G',`<div class="controls">${button('反馈资产','labTab','list',lab.tab==='list'?'primary':'')}
      ${button('成熟度看板','labTab','board',lab.tab==='board'?'primary':'')}${button('待处理事项','labTab','pending',lab.tab==='pending'?'primary':'')}
      ${button('查看经验谱系','relation','version')}</div>
      <p class="live" data-lab-feedback aria-live="polite"></p>
      <div class="controls">${select('状态','lab:status',all(statuses),lab.status)}
      ${select('成熟度','lab:maturity',all(maturity),lab.maturity)}
      ${select('工作类型','lab:type',{all:'全部',...types,reference:'参考'},lab.type)}
      ${select('关联目标','lab:goal',{all:'全部',...goalNames},lab.goal)}
      ${select('处理状态','lab:pending',{all:'全部',pending:'待处理'},lab.pending)}</div>
      ${lab.tab==='board' ? `<div class="board">${columns.map((title,i)=>`<section class="lane"><h4>${title}</h4>${shown.filter(f=>group(f)===i).map(item).join('')}</section>`).join('')}</div>`
        : shown.map(item).join('') || '<p>没有匹配资产。</p>'}`);
  }
  function localGraph(flows) {
    const widths = [0, 218, 436];
    const wrap = value => {
      const glyphs = [...value];
      return Array.from({length:Math.ceil(glyphs.length/13)},(_,i)=>glyphs.slice(i*13,(i+1)*13).join('')).slice(0,3);
    };
    return `<div class="diagram"><svg viewBox="0 0 660 218" role="img" aria-label="所选节点的局部关系路径">${flows.map(([title,...nodes],row)=> {
      const y=16+row*104;
      return `<text class="minor" x="330" y="${y}">${escaped(title)}</text>`+nodes.map((node,i)=>{
        const x=widths[i]+10;
        const word=wrap(node);
        const tone=title==='目标贡献'?'green':title==='计划修订'?'orange':'purple';
        return `<rect class="node ${tone}" x="${x}" y="${y+15}" width="190" height="68" rx="8"/>${word.map((val,j)=>`<text class="minor" x="${x+95}" y="${y+52+(j-(word.length-1)/2)*16}">${escaped(val)}</text>`).join('')}
          ${i<2?`<text x="${x+204}" y="${y+54}">→</text>`:''}`;
      }).join('');
    }).join('')}</svg></div>`;
  }
  function renderH() {
    const a=action();
    const f=asset();
    const live=usedBy(a.id);
    const versions = Object.fromEntries([['current','V'+f.v+' 当前版本'],...f.versions.map(v=>[String(v.v),'V'+v.v+' 历史版本'])]);
    const oldVersion = f.versions.find(v=>String(v.v)===state.relationVersion);
    const paths = {
      action:[['目标贡献',a.title,a.outcome || '待记录成果', goalNames[a.plan]],['经验复用',a.title,live.map(app=>app.title+' V'+app.v).join('、') || '待采用经验','后续效果验证']],
      outcome:[['目标贡献',a.outcome || '模拟成果',planNames[a.plan],goalNames[a.plan]],['经验来源',a.outcome || '原始证据','观察与假设',f.title]],
      feedback:[['经验复用',f.source,f.title,'采用 → 验证'],['计划修订',f.title, state.proposal?.after || '待确认修订',planNames[state.plan]]],
      version:[['版本演进',f.source,oldVersion ? 'V'+oldVersion.v+' '+oldVersion.title : 'V1 原始经验', 'V'+f.v+' 当前版'],['衍生资产','反馈版本','工作流程','自动化候选']]
    };
    const flows = paths[state.relation];
    const actionOptions = Object.fromEntries(state.actions.filter(item=>state.relation!=='outcome'||item.outcome||item.id===a.id).map(item=>[item.id,item.title]));
    const assetOptions = Object.fromEntries(state.assets.map(item=>[item.id,item.title]));
    set('H',`${select('选择关系类型','relation', {action:'行动',outcome:'成果',feedback:'反馈',version:'经验版本'},state.relation)}
      ${['action','outcome'].includes(state.relation) ? select('选择行动或来源','relationAction',actionOptions,a.id) : select('选择反馈','relationAsset',assetOptions,f.id)}
      ${state.relation==='version' ? select('选择版本','relationVersion',versions,oldVersion ? state.relationVersion : 'current') : ''}
      ${localGraph(flows)}
      ${flows.map(([heading,...nodes])=>`<details><summary>${heading}</summary><p>${nodes.map(escaped).join(' → ')}</p></details>`).join('')}
      ${list(f.versions.map(v=>'历史版本 V'+v.v+' · '+v.title))}
      <div class="controls">${button('打开反馈详情','viewFeedback',f.id)}</div>`);
  }
  function plot(rows, names, max, unit) {
    if (!rows.length) return '<p>样本不足。</p>';
    const colors=['blue','green','purple'];
    const sx = i => 40+i*(480/Math.max(rows.length-1,1));
    const sy = value => 145 - value*118/max;
    return `<div class="diagram"><svg viewBox="0 0 560 175" role="img" aria-label="${escaped(names.join('、'))}">
      ${[0,max/2,max].map(value=>`<path class="gridline" d="M36 ${sy(value)}H533"/><text x="17" y="${sy(value)+4}" class="minor">${value}</text>`).join('')}
      ${names.map((_,n)=>`<polyline class="series ${colors[n]}" points="${rows.map((row,i)=>sx(i)+','+sy(row[n])).join(' ')}"/>
      ${rows.map((row,i)=>`<circle class="mark ${colors[n]}" cx="${sx(i)}" cy="${sy(row[n])}" r="4"/>`).join('')}`).join('')}
      ${rows.map((_,i)=>`<text class="minor" x="${sx(i)}" y="166">${i+1}${unit}</text>`).join('')}</svg></div>`;
  }
  function renderI() {
    const period = state.period === 'recent';
    const group=state.chartType;
    const estimates = group==='simple' ? [] : (group==='build' ? [[35,50],[40,48],[45,44],[35,35]] : samples.examples);
    const shown = period ? estimates.slice(-3) : estimates;
    const duration = shown.length ? (shown.reduce((sum, [plan,actual])=>sum+Math.abs(plan-actual),0)/shown.length).toFixed(1) : null;
    const naturalMatches = app => group==='all' || actionFor(app.action)?.type===group;
    const applied = state.applications.filter(naturalMatches);
    const validated = applied.map(app=>latestEffect(app.id)).filter(x=>x&&x.effect!=='later');
    const recommended=state.offers.filter(row=>group==='all'||row.type===group).length;
    const positives=validated.filter(x=>x.effect==='positive').length;
    const negatives=validated.filter(x=>x.effect==='negative').length;
    const historicalAssets=state.assets.filter(f=>group==='all'||f.type===group);
    const baseStable = historicalAssets.filter(f=>['M2','M3','M4'].includes(f.maturity)).length;
    const adoption = group==='simple' ? [] : [
      [1,0],[2,1],[2,1],[4,2],[4,3],[5+applied.length,3+validated.length]
    ];
    const capability = group==='all' ? samples.ability.map((row,i)=>
      i<5 ? row : [row[0]+state.assets.length-6, row[1]+Math.max(0,baseStable-2), row[2]+state.assets.filter(x=>x.maturity==='M4').length]) : [];
    const range = values => period ? values.slice(-3) : values;
    set('I',`<div class="controls">${select('时间范围','dashboardPeriod',{all:'全部样本',recent:'最近三期'},state.period)}
      ${select('工作类型','dashboardType',{all:'全部',...types},group)}</div>
      <div class="brief-grid"><div class="chart"><h4>模拟估时偏差</h4>
      <p class="metric">${duration===null?'样本不足':duration+' 分钟平均绝对误差'}</p>
      ${plot(shown.map(([plan,actual])=>[Math.abs(plan-actual)]),['估时绝对误差'],60,'次')}
      <details><summary>查看计划和实际数据</summary>${shown.map(([plan,actual],i)=>`<div><strong>第 ${i+1} 次</strong> · 计划 ${plan} / 实际 ${actual} 分钟</div>`).join('')}</details>
      </div><div class="chart"><h4>演示会话中的验证和资产</h4>
      <p>推荐 ${recommended} · 采用 ${applied.length} · 已评价 ${validated.length} · 正向 ${positives} · 负向 ${negatives} · 待评 ${applied.length-validated.length}</p>
      <p>资产 ${historicalAssets.length} · 成熟方法和能力 ${baseStable} · 自动化能力 ${historicalAssets.filter(x=>x.maturity==='M4').length}</p>
      <p>${negatives?'有反向证据。查看待处理事项并复核适用条件。':applied.length && validated.length===0?'已有采用，尚未回收证据。':'此处记录观察，样本不足时暂缓结论。'}</p>
      <p><small>推荐按行动或创建场景去重。会话采用和评价实时更新，维护成本及返工需有可比记录才能估算。</small></p></div>
      <div class="chart"><h4>模拟采用及验证趋势</h4><p>蓝色为采用，绿色为已评价。本轮演示加入最后一期。</p>
      ${plot(range(adoption),['采用','已评价'],Math.max(10,5+applied.length),'周')}</div>
      <div class="chart"><h4>模拟能力资产积累</h4><p>蓝色为经验资产，绿色为成熟方法，紫色虚线为自动化。</p>
      ${plot(range(capability),['经验资产','成熟方法','自动化'],Math.max(30,23+state.assets.length-6),'周')}</div></div>`);
  }
  function renderAll() {
    renderA(); renderB(); renderC(); renderD(); renderE(); renderF(); renderG(); renderH(); renderI();
  }

  function go(key) {
    const title = document.querySelector('#demo-' + key + ' h3');
    title.tabIndex = -1;
    title.focus();
  }
  function startMove(id, destination) {
    const a = actionFor(id);
    if (!a || !labels[destination] || a.state===destination) return;
    state.selected=id;
    if (destination==='archive') {
      renderAll();
      go('e');
      speak('可在归档窗口确认结果、理由和可选的反馈处理。','E');
      return;
    }
    popup('move','确认移动行动',`<p>${escaped(a.title)} · ${labels[a.state]} → ${labels[destination]}</p>
      ${field('本次状态变化理由','reason','',true)}`,'确认移动',{id,destination});
  }
  function startApply(id, fId) {
    const a=actionFor(id);
    const f=feedbackFor(fId);
    if (!a || !f || a.state==='archive' || f.status==='停用') {
      speak('请先选择可执行的行动和仍可采用的经验。','A');
      return;
    }
    const after=result(a,[f]);
    popup('apply','确认采用经验',`<p>${escaped(a.title)} · ${escaped(f.title)} / V${f.v}</p>
      <p>计划 ${a.minutes} → ${after.minutes} 分钟</p>${list(after.steps)}
      ${field('本次实际采用方式','mode',f.effect,true)}
      <label class="field">调整后的耗时（分钟）<input type="number" name="minutes" min="1" max="480" value="${after.minutes}" required></label>
      ${area('调整后的执行步骤（每行一项）','steps',after.steps.join('\n'),true)}`,'确认采用',{id,fId});
  }
  function propose(fId, plan, kind='plan') {
    const f=feedbackFor(fId);
    if (!f || !planNames[plan]) return;
    const before=accepted(plan,kind)?.after ?? initialPlan(plan,kind);
    const goal=kind==='goal';
    popup('propose',goal?'预览目标修订建议':'预览计划修订建议',`<p>${escaped(goal?goalNames[plan]:planNames[plan])} · ${escaped(f.title)}</p>
      <p>原计划 · ${escaped(before)}</p>
      ${area(goal?'修订后目标':'修订后计划','after', before+'，'+f.effect,true)}
      ${field('依据','evidence',f.fact,true)}`,'提交修订建议',{fId,plan,kind,before});
  }
  function assetChange(act, id) {
    const f=feedbackFor(id);
    if (!f) return;
    const totals=feedbackTotals(f);
    if (act==='promote' && (f.maturity==='M4' || totals.positive===0)) {
      speak(f.maturity==='M4'?'已到达 M4。':'升级需要至少一条正向证据。');
      const local = panes.G.querySelector('[data-lab-feedback]');
      if (local) local.textContent = document.querySelector('#demo-live').textContent;
      return;
    }
    const extra=act==='assetEdit' ? field('核心建议','title',f.title,true)+field('适用条件','applies',f.applies,true) :
      act==='promote' ? `<p>正向 ${totals.positive} · 负向 ${totals.negative}。请确认要引用的证据。</p>` : '';
    popup(act,{assetEdit:'修订经验',suspend:'停用经验',promote:'确认成熟度升级'}[act],
      '<p>'+escaped(f.title)+' · V'+f.v+'</p>'+extra+area('依据或理由','why','',true),
      {assetEdit:'保存新版本',suspend:'确认停用',promote:'确认升级'}[act],{id});
  }
  function editArchiveInput(node) {
    const a=action();
    const draft=archivedDraft(a.id);
    const fields={archiveOutcome:'outcome', archiveReason:'reason', archiveResult:'result',
      archiveContribution:'contribution', archiveNext:'next', archiveFeedback:'feedback', archiveActual:'actual', archiveEvidence:'evidence'};
    if (Object.hasOwn(fields,node.name)) draft[fields[node.name]]=node.value;
    if (node.name.includes(':')) {
      const [part,id]=node.name.split(':');
      const value=draft.evaluation[id] ??= {effect:'pending',evidence:''};
      value[part==='eval'?'effect':'evidence']=node.value;
    }
    panes.E.querySelector('[data-archive-preview]').textContent=previewArchive(a,draft);
  }
  function archive(quick) {
    const a=action();
    const draft=archivedDraft(a.id);
    if (a.state!=='archive') {
      const actual=draft.result.trim();
      const reason=draft.reason.trim();
      if (!actual || !reason) {
        speak('请填写实际结果和归档理由。','E');
        return;
      }
      a.wasArchived = true;
      a.state='archive';
      a.result = a.result ? a.result + '\n\n' + actual : actual;
      a.lastReason=reason;
      if (draft.actual) a.actual = Number(draft.actual);
    }
    if (!quick) {
      if (draft.outcome.trim()) {
        a.outcome=draft.outcome.trim();
        a.outcomeEvidence=draft.evidence.trim();
        a.contribution=draft.contribution;
      }
      for (const app of usedBy(a.id)) {
        const evaluation=draft.evaluation[app.id];
        if (evaluation) recordEffect(app,evaluation.effect,evaluation.evidence.trim());
      }
      if (draft.feedback.trim()) {
        const title=draft.feedback.trim();
        const id='feedback-'+ ++state.serial;
        state.assets.push({id,title,status:'待验证',maturity:'M1',used:0,positive:0,negative:0,recommended:0,
          type:a.type,scope:'L1 行动',source:a.title,sourceId:a.id,fact:a.result,applies:types[a.type],
          effect:'增加复用提醒：'+title,steps:[title],v:1,versions:[]});
        state.focusFeedback=id;
      }
      if (draft.next.trim()) {
        const previous=accepted(a.plan,'plan');
        state.plan=a.plan;
        state.evolutionKind='plan';
        state.proposal={plan:a.plan,kind:'plan',before:previous?.after ?? initialPlan(a.plan,'plan'),after:draft.next.trim(),
          feedback:a.title,evidence:a.outcome || a.result};
      }
    }
    delete state.archive[a.id];
    renderAll();
    speak(quick?'快速归档完成。未评价的采用留在 Lab 待办。':'已保存归档及所选反馈处理。详情、Lab 和仪表盘已更新。','E');
  }

  document.addEventListener('click', event=>{
    const target=event.target.closest('[data-act]');
    if (!target) return;
    const { act,id }=target.dataset;
    switch (act) {
      case 'reset': state=initial(); if (dialog.open) dialog.close(); renderAll(); speak('演示已重置。'); break;
      case 'close': dialog.close(); break;
      case 'chooseGoal': state.plan=id; state.evolutionKind='goal'; renderF(); go('f'); break;
      case 'scope': state.filterPlan=id; if(id!=='all') state.plan=id; renderAll(); break;
      case 'chooseAction': state.selected=id; renderAll(); break;
      case 'viewFeedback': viewFeedback(id); break;
      case 'go': go(id); break;
      case 'relation': state.relation=id; renderH(); go('h'); break;
      case 'apply': startApply(state.selected,id); break;
      case 'ignore': state.ignored.push(state.selected+':'+id); renderA(); speak('已忽略本次推荐。','A'); break;
      case 'propose': propose(id,action().plan); break;
      case 'decide': {
        const proposal=state.proposal;
        if (!proposal) return;
        const previous=accepted(proposal.plan,proposal.kind);
        state.revisions.push({...proposal,decision:id,v:(previous?.v ?? 1)+(id==='接受'?1:0)});
        if (id!=='延后') state.proposal=null;
        renderF();
        speak(id==='接受'?'已接受建议并保存新版本。':'已记录修订决定。');
        break;
      }
      case 'labTab': state.lab.tab=id; renderG(); break;
      case 'assetEdit':
      case 'suspend':
      case 'promote': assetChange(act,id); break;
    }
  });
  document.addEventListener('input', event=>{
    const node=event.target;
    if (node.closest('#archive-form')) editArchiveInput(node);
    if (node.closest('#create-form')) {
      if (node.name==='createTitle') state.create.title=node.value;
      if (node.name==='createMinutes') {
        state.create.minutes=node.value;
        panes.C.querySelector('[data-create-preview]').innerHTML=createPreview();
      }
    }
  });
  document.addEventListener('change', event=>{
    const node=event.target;
    const field=node.name;
    if (field==='boardState') {
      const destination=node.value;
      node.value=action().state;
      startMove(state.selected,destination);
    } else if (field==='createType') {
      state.create.type=node.value; state.create.choices=[]; renderC();
    } else if (field==='createPlan') {
      state.create.plan=node.value; renderC();
    } else if (field==='createChoice') {
      if(node.checked) state.create.choices.push(node.value);
      else state.create.choices=state.create.choices.filter(id=>id!==node.value);
      renderC();
      panes.C.querySelector('input[value="'+node.value+'"]')?.focus();
    } else if (field==='evolutionPlan') { state.plan=node.value; renderF(); }
    else if (field==='evolutionKind') { state.evolutionKind=node.value; renderF(); }
    else if (field==='reviewPeriod') { state.reviewPeriod=node.value; renderF(); }
    else if (field?.startsWith('lab:')) { state.lab[field.slice(4)]=node.value; renderG(); }
    else if (field==='relation') { state.relation=node.value; renderH(); }
    else if (field==='relationAction') { state.selected=node.value; renderAll(); }
    else if (field==='relationAsset') { state.focusFeedback=node.value; state.relationVersion='current'; renderB(); renderH(); }
    else if (field==='relationVersion') { state.relationVersion=node.value; renderH(); }
    else if (field==='dashboardPeriod') { state.period=node.value; renderI(); }
    else if (field==='dashboardType') { state.chartType=node.value; renderI(); }
  });

  document.addEventListener('submit', event=>{
    event.preventDefault();
    const form=event.target;
    if(form.id==='create-form') {
      const config=state.create;
      const title=config.title.trim();
      if (!title) {
        speak('请填写行动名称。','C');
        return;
      }
      const item={id:'action-'+ ++state.serial,title,type:config.type,plan:config.plan,state:'plan',minutes:Number(config.minutes),
        steps:['执行原计划','回顾实际结果']};
      state.actions.push(item);
      for (const f of matches(item).filter(f=>config.choices.includes(f.id))) apply(item,f);
      state.selected=item.id;
      state.filterPlan='all';
      state.create={...config,choices:[],session:config.session+1};
      renderAll();
      speak('新行动已加入看板，已确认的采用保留版本与执行变化。','C');
    } else if(form.id==='archive-form') {
      archive(event.submitter?.name==='quick');
    } else if (form.id==='dialog-form') {
      const { mode,id,fId,destination,plan,kind,before }=state.modal;
      const formData=new FormData(form);
      const get=key=>String(formData.get(key)??'').trim();
      const required=(...keys)=>keys.every(key=>get(key));
      let message;
      if (mode==='move' && required('reason')) {
        const a=actionFor(id);
        a.state=destination; a.lastReason=get('reason');
        message='已移动行动并记录状态变化理由。';
      } else if (mode==='apply' && required('mode','steps','minutes')) {
        const steps=get('steps').split(/\r?\n/).map(step=>step.trim()).filter(Boolean);
        const applied=apply(actionFor(id),feedbackFor(fId),get('mode'),{minutes:Number(get('minutes')),steps});
        message=applied?'已采用经验。执行步骤、采用标识和待验证记录已更新。':'此前已采用此经验。';
        state.focusFeedback=fId;
      } else if (mode==='propose' && required('after','evidence')) {
        state.plan=plan;
        state.evolutionKind=kind;
        state.proposal={plan,kind,before,after:get('after'),evidence:get('evidence'),feedback:feedbackFor(fId).title};
        message='修订建议已建立，请在演进中审阅。';
      } else if (['assetEdit','suspend','promote'].includes(mode) && required('why') &&
          (mode!=='assetEdit'||required('title','applies'))) {
        const f=feedbackFor(id);
        state.focusFeedback=id;
        if(mode==='suspend') {
          f.status='停用';
          f.suspension=get('why');
          message='已停用经验。历史采用与验证保留。';
        } else {
          f.versions.push({v:f.v,title:f.title,applies:f.applies,maturity:f.maturity,why:get('why')});
          f.v++;
          if(mode==='promote') {
            f.maturity='M'+(Number(f.maturity.slice(1))+1);
            f.status=Number(f.maturity.slice(1))>=3?'已固化':'已验证';
            message='已根据所填证据升级，保留旧版本。';
          } else {
            f.title=get('title'); f.applies=get('applies'); f.status='待验证';
            message='已保留旧内容并创建新版本。';
          }
        }
      } else {
        document.querySelector('#dialog-error').textContent='请填写必填信息后再确认。';
        return;
      }
      dialog.close();
      renderAll();
      speak(message,mode==='apply'||mode==='move'?'A':undefined);
      if(mode==='propose') go('f');
    }
  });
  dialog.addEventListener('close',()=>{ state.modal=null; });

  let drag;
  const allowedDrag=(target)=>target && drag &&
    ((drag.kind==='action'&&target.dataset.drop==='lane') ||
     (drag.kind==='feedback'&&['action','plan','goal'].includes(target.dataset.drop)));
  document.addEventListener('dragstart',event=>{
    const source=event.target.closest('[data-drag]');
    if(!source) return;
    drag={kind:source.dataset.drag,id:source.dataset.id};
    event.dataTransfer.setData('text/plain',drag.id);
    event.dataTransfer.effectAllowed=drag.kind==='action'?'move':'copy';
  });
  const dropTarget = node => node.closest(drag?.kind==='action' ? '[data-drop="lane"]' : '[data-drop]');
  document.addEventListener('dragover',event=>{
    const target=dropTarget(event.target);
    if(!allowedDrag(target)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect=drag.kind==='action'?'move':'copy';
    target.classList.add('drop-active');
  });
  document.addEventListener('dragleave',event=>{
    const target=dropTarget(event.target);
    if(target && !target.contains(event.relatedTarget)) target.classList.remove('drop-active');
  });
  function clearDrag() {
    drag=null;
    document.querySelectorAll('.drop-active').forEach(el=>el.classList.remove('drop-active'));
  }
  document.addEventListener('drop',event=>{
    const target=dropTarget(event.target);
    if(!allowedDrag(target)) return;
    event.preventDefault();
    const source=drag;
    clearDrag();
    if(source.kind==='action') startMove(source.id,target.dataset.state);
    else if(target.dataset.drop==='action') startApply(target.dataset.id,source.id);
    else propose(source.id,target.dataset.id,target.dataset.drop);
  });
  document.addEventListener('dragend',clearDrag);
  renderAll();
})();
