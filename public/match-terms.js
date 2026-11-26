const genericWords = new Set(['计划', '任务', '行动', '工作', '学习', '记录', '完成', '进行', '本次', '相关', '一个', '阅读', '处理']);
const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
export const words = (value) => new Set([...segmenter.segment(value.normalize('NFKC').toLowerCase())]
  .filter(({ isWordLike, segment }) => isWordLike && segment.length >= 2 && !genericWords.has(segment))
  .map(({ segment }) => segment));
