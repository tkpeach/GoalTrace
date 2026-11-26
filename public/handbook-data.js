import { words } from './match-terms.js';

// These projections are shared by the local API and the workspace UI.
export function sourceFor(workspace, versionId) {
  for (const asset of workspace.feedback.assets) {
    const version = asset.versions.find(item => item.id === versionId);
    if (version) return { asset, version };
  }
}

export function bookFor(workspace, bookId, versionId) {
  const book = workspace.handbooks.books.find(item => item.id === bookId);
  const version = versionId ? book?.versions.find(item => item.id === versionId) : book?.versions.at(-1);
  return version && { book, version };
}

function availableRule(workspace, rule, action) {
  return rule.refs.filter(ref => ref.role === 'support').every(ref => {
    const source = sourceFor(workspace, ref.versionId);
    return source && !source.asset.paused && source.asset.currentVersionId === ref.versionId && (!action || (source.version.source.actionId !== action.id &&
      !source.version.exclusions.some(tag => action.tags?.includes(tag))));
  });
}

export function activeRules(workspace, version, action) {
  const rules = version.rules.filter(rule => availableRule(workspace, rule, action));
  if (version.rules.some(rule => rule.required && !rules.includes(rule))) return [];
  return rules;
}

export function directory(workspace, action, { browse = false, search = '', offset = 0, limit = 12 } = {}) {
  const titleWords = action ? words(action.title) : new Set();
  const terms = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = [];
  for (const book of workspace.handbooks.books) {
    const version = book.versions.at(-1);
    const { id: versionId, number, title, scope, exclude, outcome } = version;
    const description = [title, scope, outcome].join(' ').toLowerCase();
    if (!terms.every(term => description.includes(term))) continue;
    const rules = activeRules(workspace, version, action);
    if (!rules.length) continue;
    let score = 0;
    if (action) {
      const tags = new Set(rules.flatMap(rule => rule.refs.filter(ref => ref.role === 'support')
        .flatMap(ref => sourceFor(workspace, ref.versionId).version.tags)));
      const sharedTags = (action.tags ?? []).filter(tag => tags.has(tag));
      const sharedWords = [...words(description)].filter(word => titleWords.has(word));
      score = sharedTags.length * 5 + sharedWords.length;
      if (!browse && !terms.length && !score) continue;
    }
    matches.push({ score, entry: { bookId: book.id, versionId, number, title, scope, exclude, outcome } });
  }
  return matches.sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title))
    .slice(offset, offset + limit).map(item => item.entry);
}

export function material(workspace, versionId) {
  const source = sourceFor(workspace, versionId);
  if (!source) return;
  const { asset, version } = source;
  const applications = workspace.feedback.applications.filter(row => row.versionId === versionId);
  return { versionId, title: version.title, scope: version.applicability, step: version.step,
    suggestion: version.suggestion, exclusions: version.exclusions, paused: !!asset.paused,
    currentVersionId: asset.currentVersionId, source: version.source,
    evaluations: workspace.feedback.validations.filter(row => applications.some(app => app.id === row.applicationId))
      .map(row => ({ id: row.id, effect: row.effect, evidence: row.evidence,
        action: applications.find(app => app.id === row.applicationId).context.actionTitle })) };
}

export function sourceStamp(workspace, versionIds) {
  const feedback = workspace.feedback;
  const ids = new Set(versionIds.map(id => sourceFor(workspace, id)?.asset.id));
  const versions = new Set(feedback.assets.filter(asset => ids.has(asset.id)).flatMap(asset => asset.versions.map(v => v.id)));
  const latest = feedback.events.filter(event => ids.has(event.aggregateId) || versions.has(event.refs?.versionId)).at(-1);
  // Any relevant append invalidates a previously reviewed packet, including pause followed by resume.
  return latest?.id ?? '';
}

export function ruleEvaluations(workspace, bookId, ruleId) {
  if (!bookId || !ruleId) return [];
  const apps = workspace.feedback.applications.filter(app => app.rule?.bookId === bookId && app.rule.ruleId === ruleId);
  return workspace.feedback.validations.filter(row => apps.some(app => app.id === row.applicationId))
    .map(row => ({ ...row, rule: apps.find(app => app.id === row.applicationId).rule }));
}

export function reviewStamp(workspace, versionIds, bookId, ruleId) {
  return [sourceStamp(workspace, versionIds), ruleEvaluations(workspace, bookId, ruleId).at(-1)?.id ?? ''].join('/');
}

export function organizingQueue(workspace) {
  const { books, decisions } = workspace.handbooks;
  const { assets, applications } = workspace.feedback;
  const items = [];
  const covered = new Set();
  for (const book of books) {
    for (const rule of book.versions.at(-1).rules) {
      const versions = rule.refs.map(ref => ref.versionId);
      for (const id of versions) covered.add(sourceFor(workspace, id)?.asset.id);
      const stamp = reviewStamp(workspace, versions, book.id, rule.id);
      if (stamp !== rule.stamp) items.push({ key: 'rule/' + book.id + '/' + rule.id, stamp,
        title: rule.title, reason: '引用材料或规则评价已更新', bookId: book.id, ruleId: rule.id, versions });
    }
  }
  const tags = new Map();
  for (const asset of assets) {
    if (covered.has(asset.id) || asset.paused) continue;
    const version = asset.versions.at(-1);
    if (applications.some(app => app.feedbackId === asset.id)) {
      items.push({ key: 'asset/' + asset.id, title: version.title, reason: '经验已有实际采用',
        stamp: sourceStamp(workspace, [version.id]), versions: [version.id] });
    }
    for (const tag of version.tags) {
      if (!tags.has(tag)) tags.set(tag, []);
      tags.get(tag).push(version.id);
    }
  }
  for (const [tag, versions] of tags) {
    if (versions.length > 1) items.push({ key: 'tag/' + tag, title: tag, reason: '多条经验共享标签，待判断是否合并',
      versions, stamp: sourceStamp(workspace, versions) + '/' + versions.join('/') });
  }
  return items.filter(item => !decisions.some(row => row.key === item.key && row.stamp === item.stamp));
}
