import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  { key: 'halfLife', label: '恢复半衰期', type: 'number', unit: '分钟', min: 1, max: 60 },
  { key: 'redWeight', label: '红灯折算系数', type: 'number', min: 0, max: 1, step: 0.05 },
  { key: 'limit', label: '目标负担上限', type: 'number', unit: '分', min: 0.1, max: 100, step: 0.1 },
]

export const scenarios: Scenario[] = [
  { name: '普通观测组', description: '用星社常规排练的恢复曲线。', values: { halfLife: 8, redWeight: 0.2, limit: 4.8 } },
  { name: '低照度小队', description: '给暗弱目标留更长的恢复时间。', values: { halfLife: 13, redWeight: 0.25, limit: 2.2 } },
  { name: '红光演练', description: '用短恢复半衰期和较低红光权重，比较排练结果。', values: { halfLife: 6, redWeight: 0.05, limit: 5.5 } },
]
