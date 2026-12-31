import { useState } from 'react';
import type { Card, Rank, Suit } from '@shared/types';
import { BookOpen, Flame, Layers, ListOrdered, Sparkles, X } from 'lucide-react';
import { SUIT_META } from './PlayingCard';

interface RulesModalProps {
  onClose: () => void;
}

type RulesTab = 'basics' | 'order' | 'hands' | 'allin';

const RANK_TEXT: Record<Rank, string> = {
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'J',
  12: 'Q',
  13: 'K',
  14: 'A',
};

function c(rank: Rank, suit: Suit): Card {
  return { rank, suit };
}

function MiniFlavorCard({ card }: { card: Card }) {
  const meta = SUIT_META[card.suit];
  return (
    <span
      className={`inline-flex flex-col items-center justify-center w-8 h-11 rounded-xl border ${meta.bg} ${meta.textureCls} ${meta.border} ${meta.text} shadow-2xs text-[11px] font-black leading-none select-none`}
    >
      <span>{RANK_TEXT[card.rank]}</span>
      <span className="text-[13px] mt-0.5">{meta.symbol}</span>
    </span>
  );
}

const PLATTER_RANKINGS: Array<{
  rank: number;
  name: string;
  desc: string;
  example: Card[];
}> = [
  {
    rank: 1,
    name: '至尊同味礼盒',
    desc: '同一口味的 10-J-Q-K-A，全场最大组合',
    example: [
      c(14, 'spades'),
      c(13, 'spades'),
      c(12, 'spades'),
      c(11, 'spades'),
      c(10, 'spades'),
    ],
  },
  {
    rank: 2,
    name: '同味连号礼盒',
    desc: '同一口味且编号连续的 5 张卡（A-2-3-4-5 最小）',
    example: [
      c(9, 'hearts'),
      c(8, 'hearts'),
      c(7, 'hearts'),
      c(6, 'hearts'),
      c(5, 'hearts'),
    ],
  },
  {
    rank: 3,
    name: '四连曲奇',
    desc: '4 张相同编号 + 1 张任意单卡',
    example: [
      c(13, 'spades'),
      c(13, 'hearts'),
      c(13, 'diamonds'),
      c(13, 'clubs'),
      c(14, 'spades'),
    ],
  },
  {
    rank: 4,
    name: '三加二礼盒',
    desc: '3 张相同编号 + 1 对相同编号（先比三连编号）',
    example: [
      c(12, 'spades'),
      c(12, 'hearts'),
      c(12, 'clubs'),
      c(8, 'diamonds'),
      c(8, 'spades'),
    ],
  },
  {
    rank: 5,
    name: '纯享同口味',
    desc: '5 张口味相同但不连续（从最大编号逐张比较）',
    example: [
      c(14, 'diamonds'),
      c(11, 'diamonds'),
      c(8, 'diamonds'),
      c(5, 'diamonds'),
      c(3, 'diamonds'),
    ],
  },
  {
    rank: 6,
    name: '阶梯连号',
    desc: '5 张编号连续但口味不同（A 可连 K 或 2，如 A-2-3-4-5）',
    example: [
      c(10, 'spades'),
      c(9, 'hearts'),
      c(8, 'clubs'),
      c(7, 'diamonds'),
      c(6, 'spades'),
    ],
  },
  {
    rank: 7,
    name: '三连曲奇',
    desc: '3 张相同编号 + 2 张不同单卡',
    example: [
      c(9, 'spades'),
      c(9, 'hearts'),
      c(9, 'diamonds'),
      c(14, 'clubs'),
      c(7, 'spades'),
    ],
  },
  {
    rank: 8,
    name: '双对拼盘',
    desc: '2 组对子 + 1 张单卡（先比大对，再比小对与单卡）',
    example: [
      c(11, 'spades'),
      c(11, 'hearts'),
      c(6, 'diamonds'),
      c(6, 'clubs'),
      c(14, 'hearts'),
    ],
  },
  {
    rank: 9,
    name: '一对曲奇',
    desc: '1 组对子 + 3 张单卡',
    example: [
      c(10, 'hearts'),
      c(10, 'clubs'),
      c(14, 'spades'),
      c(9, 'diamonds'),
      c(4, 'clubs'),
    ],
  },
  {
    rank: 10,
    name: '单块比大',
    desc: '未组成以上任意礼盒，从最大编号依次比较',
    example: [
      c(14, 'spades'),
      c(12, 'diamonds'),
      c(9, 'clubs'),
      c(5, 'hearts'),
      c(2, 'spades'),
    ],
  },
];

export function RulesModal({ onClose }: RulesModalProps) {
  const [tab, setTab] = useState<RulesTab>('basics');

  const tabs: Array<{ id: RulesTab; label: string; icon: typeof BookOpen }> = [
    { id: 'basics', label: '基本玩法', icon: Sparkles },
    { id: 'order', label: '流程与加料', icon: ListOrdered },
    { id: 'hands', label: '拼盘大小', icon: Layers },
    { id: 'allin', label: '全端上比拼', icon: Flame },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-3xl bg-white shadow-2xl border border-amber-200 overflow-hidden animate-card-pop"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-amber-100">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black text-amber-950">迈阿密曲奇玩法速查</h3>
              <p className="text-[11px] text-amber-900/60">随时查看，不影响当前烘焙进度</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-4 pt-3 pb-2 bg-amber-50/50 border-b border-amber-100">
          <div className="grid grid-cols-4 gap-1.5">
            {tabs.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex flex-col sm:flex-row items-center justify-center gap-1 rounded-2xl py-2 px-1.5 text-[11px] sm:text-xs font-extrabold transition ${
                    active
                      ? 'bg-amber-500 text-white shadow-sm'
                      : 'bg-white text-amber-900/75 hover:bg-amber-50 border border-amber-200/70'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3.5 text-xs sm:text-[13px] leading-relaxed text-slate-600">
          {tab === 'basics' && (
            <>
              <div className="rounded-2xl bg-amber-50/80 border border-amber-200/70 p-3.5">
                <h4 className="font-black text-amber-950 mb-1">1. 核心玩法（7 选 5 拼盘）</h4>
                <p>
                  整套风味卡包含 <strong>4 种花色图标</strong>（♠ 黑桃、♥ 红心、♣ 梅花、♦ 方片）×{' '}
                  <strong>13 个编号</strong>（2~10、J、Q、K、A，其中 A 最大），共 52 张。每人发{' '}
                  <strong>2 张私藏卡</strong>（仅自己可见），烘焙桌中央依次出炉最多{' '}
                  <strong>5 张公共风味卡</strong>。每人从 2 张私藏卡 + 5 张公共卡共 7 张中，自动选出<strong>最大的 5 张组合</strong>参与比拼。
                </p>
              </div>

              <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3.5 space-y-1.5">
                <h4 className="font-black text-slate-800">2. 抱走共享盘的两种方式</h4>
                <p>
                  • <strong>开盖获胜</strong>：坚持到终炉出锅后开盖比拼，组合最大者抱走共享盘全部饼干。
                </p>
                <p>
                  • <strong>其余退出</strong>：在任意阶段通过放饼干/再加料让其他玩家都选择「不要了」，无需晒卡即可直接抱走全部共享盘饼干（赢家也可选择「晒出私藏卡」）。
                </p>
              </div>

              <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3.5 space-y-1.5">
                <h4 className="font-black text-slate-800">3. 主厨与底盘标识</h4>
                <div className="flex flex-wrap gap-2 pt-0.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                    <b className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[10px]">
                      厨
                    </b>
                    主厨（每轮顺时针轮转）
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-800">
                    小垫（先垫小份底盘）
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-bold text-violet-800">
                    大垫（多垫大份底盘）
                  </span>
                </div>
                <p className="text-xs text-slate-500 pt-1">
                  每轮开始前由两位玩家先向共享盘放入基础底盘饼干。若建房开启了「每 N 轮翻倍升盘」，系统会自动翻倍提升小垫与大垫饼干数。
                </p>
              </div>

              <div className="rounded-2xl bg-orange-50/70 border border-orange-200/80 p-3.5 space-y-1">
                <h4 className="font-black text-amber-950">4. 饼干吃光旁观与房主补充饼干</h4>
                <p>
                  • 一轮结束后饼干归零的玩家会<strong>自动退出到旁观席</strong>（可继续观看公共卡与进展）。
                </p>
                <p>
                  • 若房间开启了「允许房主补充饼干」，房主可在顶部<strong>「房主管理」</strong>给好友补充饼干，下一轮自动重新上桌；终局饼干榜会按总领饼干数统计净增减。
                </p>
              </div>
            </>
          )}

          {tab === 'order' && (
            <>
              <div className="rounded-2xl bg-amber-50/80 border border-amber-200/70 p-3.5 space-y-2">
                <h4 className="font-black text-amber-950">1. 每轮的 4 个出炉阶段</h4>
                <ol className="space-y-1.5 list-decimal list-inside">
                  <li>
                    <strong>备料阶段</strong>：小垫、大垫先放底盘饼干，每人分发 2 张私藏风味卡，进行第一阶段表态。
                  </li>
                  <li>
                    <strong>第一炉</strong>：桌中央出炉前 <strong>3 张公共风味卡</strong>，进行第二阶段表态。
                  </li>
                  <li>
                    <strong>第二炉</strong>：桌中央加出第 <strong>4 张公共风味卡</strong>，进行第三阶段表态。
                  </li>
                  <li>
                    <strong>终炉出锅</strong>：出炉第 <strong>5 张公共风味卡</strong>，最后一轮表态后未退出玩家进入<strong>开盖比拼</strong>。
                  </li>
                </ol>
              </div>

              <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3.5 space-y-2">
                <h4 className="font-black text-slate-800">2. 行动顺序（顺时针轮转）</h4>
                <div className="rounded-xl bg-white p-2.5 border border-slate-200/80">
                  <div className="font-extrabold text-amber-800 mb-0.5">3 ~ 9 人局（标准顺序）</div>
                  <p>• 位置顺序：主厨（厨）→ 左侧小垫 → 左侧大垫 → 下一位玩家。</p>
                  <p>
                    • <strong>备料阶段</strong>：从<strong>大垫左侧第一位玩家</strong>开始顺时针行动，大垫最后表态。
                  </p>
                  <p>
                    • <strong>第一炉 / 第二炉 / 终炉</strong>：从<strong>主厨左侧第一位存活玩家</strong>（通常是小垫）开始顺时针行动，主厨最后行动。
                  </p>
                </div>

                <div className="rounded-xl bg-white p-2.5 border border-slate-200/80">
                  <div className="font-extrabold text-orange-700 mb-0.5">2 人双人对局（特例规则）</div>
                  <p>• <strong>主厨同时担任小垫</strong>，另一位担任大垫。</p>
                  <p>
                    • <strong>备料阶段</strong>：由<strong>主厨/小垫先行动</strong>。
                  </p>
                  <p>
                    • <strong>第一炉起各阶段</strong>：由<strong>大垫先行动</strong>，主厨后行动。
                  </p>
                </div>
              </div>

              <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3.5 space-y-1">
                <h4 className="font-black text-slate-800">3. 轮到你时的可选操作</h4>
                <p>• <strong>不要了</strong>：退出本轮比拼，不再放饼干，已放入饼干不退。</p>
                <p>• <strong>先等等</strong>：前面无人加料时，不放饼干直接把行动权交给下家。</p>
                <p>• <strong>跟同份</strong>：补齐与当前最高投入相同的饼干数继续留在桌内。</p>
                <p>• <strong>放饼干 / 再加料</strong>：提高本阶段投入的饼干数。</p>
                <p>• <strong>全端上</strong>：将自己剩余的全部饼干一次推入共享盘。</p>
              </div>

              <div className="rounded-2xl bg-amber-50/75 border border-amber-200/80 p-3.5 space-y-1.5">
                <h4 className="font-black text-amber-950">4. 放饼干与再加料规则</h4>
                <p>
                  • <strong>最低起步量</strong>：本阶段尚无人放饼干时，首次主动放饼干须不少于 <strong>1 个当前大垫</strong>；若剩余饼干不足 1 个大垫，可直接选择「全端上」。
                </p>
                <p>
                  • <strong>最小加料增量</strong>：同一阶段内，每次再加料多出的增量须 <strong>≥ 上一次放饼干或加料的增量</strong>，且 <strong>≥ 1 个当前大垫</strong>（例如大垫为 10，A 放 10、B 加料至 20，增量为 10，C 再加料须至少至 30）。
                </p>
                <p>
                  • <strong>各阶段独立重置</strong>：备料、第一炉、第二炉、终炉 4 个阶段的加料限制相互独立；进入下一阶段后自动清零重置，不受上一阶段投入额影响。
                </p>
                <p>
                  • <strong>不限加料次数</strong>：同一阶段内无加料次数上限，可连续加料，直至其他玩家选择「跟同份」、「不要了」或「全端上」。
                </p>
              </div>
            </>
          )}

          {tab === 'hands' && (
            <div className="space-y-2">
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-bold text-amber-900">
                拼盘等级从大到小排列（1 最大，10 最小）。注意：<strong>♠ 黑桃 / ♥ 红心 / ♣ 梅花 / ♦ 方片 4 种图标完全平等，不比图标大小</strong>！
              </div>

              {PLATTER_RANKINGS.map((h) => (
                <div
                  key={h.rank}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-2xl bg-amber-50/40 border border-amber-100 p-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-black ${
                          h.rank <= 3
                            ? 'bg-amber-400 text-amber-950'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {h.rank}
                      </span>
                      <span className="font-black text-slate-800">{h.name}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">{h.desc}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {h.example.map((card, i) => (
                      <MiniFlavorCard key={i} card={card} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'allin' && (
            <>
              <div className="rounded-2xl bg-rose-50/75 border border-rose-200/80 p-3.5 space-y-1.5">
                <h4 className="font-black text-rose-800">1. 什么是「全端上」？</h4>
                <p>
                  无论桌上别人加了多少饼干，如果你剩余饼干不够跟同份，随时可以选择 <strong>全端上</strong>，把所有剩余饼干推进共享盘，<strong>你永远不会因为饼干少而被迫退出</strong>。
                </p>
                <p>
                  当场上所有未退出玩家都已「全端上」（或仅剩 1 人还有剩余饼干且已跟齐）时，系统会停止后续加料，<strong>自动依次出炉剩余所有公共风味卡直至开盖比拼</strong>。
                </p>
              </div>

              <div className="rounded-2xl bg-amber-50/80 border border-amber-200/70 p-3.5 space-y-2">
                <h4 className="font-black text-amber-950">2. 主盘与分盘怎么分？</h4>
                <p>
                  你最多只能从每位对手身上抱走<strong>与你投入等量的饼干</strong>。当不同饼干数的玩家选择全端上时，系统会自动把共享盘拆分成「主盘」和「分盘」分别分配：
                </p>
                <div className="rounded-xl bg-white p-3 border border-amber-200/80 text-xs space-y-1">
                  <div className="font-extrabold text-slate-800">🌰 举例说明：</div>
                  <p>A 仅剩 100 块饼干全端上，B 和 C 各放入 300 块饼干：</p>
                  <p>
                    • <strong>主盘 = 100 × 3 = 300 🍪</strong>（A、B、C 三人共同争夺）
                  </p>
                  <p>
                    • <strong>分盘 = 200 × 2 = 400 🍪</strong>（仅 B、C 两人争夺，A 不参与）
                  </p>
                  <p className="text-amber-800 font-semibold pt-0.5">
                    若最终拼盘大小 A &gt; B &gt; C：A 抱走主盘 300 🍪，B 抱走分盘 400 🍪！
                  </p>
                </div>
                <p className="text-[11px] text-slate-500">
                  注：如果某位玩家多放的饼干无人跟同份，超额部分会自动退还给该玩家。
                </p>
              </div>

              <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3.5 space-y-1.5">
                <h4 className="font-black text-slate-800">3. 少饼干全端上规则</h4>
                <p>
                  如果一名剩余饼干较少的玩家选择全端上，但比当前最高投入多出的部分<strong>小于最小加料增量</strong>，则不视为一次完整加料：本阶段已经表态过的其他玩家只能选择<strong>跟同份补齐或不要了</strong>，不能借此重新加料。
                </p>
              </div>

              <div className="rounded-2xl bg-orange-50/75 border border-orange-200/80 p-3.5 space-y-1.5">
                <h4 className="font-black text-amber-950">4. 开盖比拼与平分共享盘</h4>
                <p>
                  • <strong>比拼顺序</strong>：先比拼盘等级 → 同等级比核心编号（如对子大小、三连大小）→ 再比剩余单卡编号大小。
                </p>
                <p>
                  • <strong>只看最佳 5 张</strong>：每人只取 7 张里的最大 5 张卡，第 6、7 张不影响胜负；如果 5 张公共卡本身就是最大组合，大家平分共享盘。
                </p>
                <p>
                  • <strong>不比口味 & 平分余饼干</strong>：组合完全相同时平分对应共享盘；若出现无法整除的 1 块余饼干，归属<strong>主厨顺时针方向最近</strong>的赢家。
                </p>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-amber-100 bg-amber-50/40 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl bg-amber-500 border-b-4 border-amber-700 px-6 py-2 text-sm font-black text-white shadow-xs active:border-b-0 active:translate-y-0.5 transition"
          >
            知道了，回到烘焙桌
          </button>
        </div>
      </div>
    </div>
  );
}
