import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  { key: 'type', label: '动作类型', type: 'select', options: ['红灯', '白灯', '观测'] },
  { key: 'minute', label: '开始时刻', type: 'number', unit: '分钟', min: 0, max: 360 },
  { key: 'duration', label: '照明持续时间', type: 'number', unit: '分钟', min: 0, max: 60 },
  { key: 'lux', label: '估计照度', type: 'number', unit: 'lx', min: 0, max: 100, step: 0.1 },
]

export const seedRecords: Item[] = [
  { id: 'N01', name: '入口签到', group: '灯光动作', values: { type: '白灯', minute: 0, duration: 4, lux: 2.8 }, note: '前台对号后关闭签到灯。' },
  { id: 'N02', name: '设备调焦', group: '灯光动作', values: { type: '红灯', minute: 7, duration: 8, lux: 0.8 }, note: '红灯朝地，光斑避开目镜。' },
  { id: 'N03', name: '双星定位', group: '观测目标', values: { type: '观测', minute: 16, duration: 0, lux: 0 }, note: '先做寻星镜点位口令。' },
  { id: 'N04', name: '赤道仪排障', group: '灯光动作', values: { type: '白灯', minute: 23, duration: 3, lux: 4.5 }, note: '只在接线台开白灯。' },
  { id: 'N05', name: '手绘星图', group: '灯光动作', values: { type: '红灯', minute: 24, duration: 10, lux: 0.5 }, note: '会与排障重叠两分钟。' },
  { id: 'N06', name: 'M13 球状星团', group: '观测目标', values: { type: '观测', minute: 38, duration: 0, lux: 0 }, note: '优先让后排轮换口径较小的镜筒。' },
  { id: 'N07', name: 'M57 环状星云', group: '观测目标', values: { type: '观测', minute: 55, duration: 0, lux: 0 }, note: '暗场任务开始前回看前一轮排障记录。' },
]
