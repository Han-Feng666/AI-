import { db } from './db.js';
import { getNovel, getCharacters, getRelationships, getChapters, getChapter, getMaxChapterIndex, scanAiPatterns, scanAiPunctuation, scanAdjDensity } from './lib.js';
import { getQualityStats } from './db.js';
import { getOverdueForeshadowStats } from './memory.js';
import { getActiveJobByNovel } from './jobs.js';
import { webSearch, formatSearchResults } from './web_search.js';

// Phase 5：Manager 工具注册器。
// schema 用于透传给 LLM 的 OpenAI function-calling 协议。
// 每项含 { name, description, parameters(openai schema), needsAuth, executor }
export const toolRegistry = {
  get_novel_progress: {
    needsAuth: false,
    schema: {
      type: 'function',
      function: {
        name: 'get_novel_progress',
        description: '查询任意小说当前的生成进度、章节数与世界状态。用于作者询问"现在 A 书写得怎样了"。',
        parameters: {
          type: 'object',
          properties: { novel_id: { type: 'integer', description: '小说 ID' } },
          required: ['novel_id']
        }
      }
    },
    executor: async ({ novel_id }) => {
      const novel = getNovel(novel_id);
      if (!novel) return { error: '小说不存在' };
      const chapters = getChapters(novel_id);
      const active = getActiveJobByNovel(novel_id);
      return {
        title: novel.title,
        status: novel.status,
        chapterCount: chapters.length,
        wordsWritten: chapters.reduce((s, c) => s + (c.word_count || 0), 0),
        targetChapters: novel.target_chapters,
        lastActivity: novel.updated_at,
        activeJob: active ? { stage: active.stage, status: active.status, progress: active.progress } : null
      };
    }
  },

  list_chapters: {
    needsAuth: false,
    schema: {
      type: 'function',
      function: {
        name: 'list_chapters',
        description: '列出指定小说的章节目录（章节序号、标题、字数、状态、概要）。作者问"第几章写了什么/有哪些章节"时先调用此工具拿到章节序号，再用 read_chapter 读取正文。',
        parameters: {
          type: 'object',
          properties: { novel_id: { type: 'integer', description: '小说 ID' } },
          required: ['novel_id']
        }
      }
    },
    executor: async ({ novel_id }) => {
      const novel = getNovel(novel_id);
      if (!novel) return { error: '小说不存在' };
      const chapters = getChapters(novel_id);
      return {
        title: novel.title,
        chapterCount: chapters.length,
        chapters: chapters.map((c) => ({
          chapterIndex: c.chapter_index,
          title: c.title,
          wordCount: c.word_count || 0,
          status: c.status,
          summary: String(c.summary || '').slice(0, 100)
        }))
      };
    }
  },

  read_chapter: {
    needsAuth: false,
    schema: {
      type: 'function',
      function: {
        name: 'read_chapter',
        description: '读取指定小说某一章的正文内容。用于作者要求"看看第 N 章写得怎么样/帮我检查第 N 章/评一下这一章"。章节序号可用 list_chapters 查询。返回正文（超长时自动截断，可用 start 参数分段读取）。',
        parameters: {
          type: 'object',
          properties: {
            novel_id: { type: 'integer', description: '小说 ID' },
            chapter_index: { type: 'integer', description: '章节序号（从 1 开始）' },
            start: { type: 'integer', description: '可选，从正文第几个字符开始读（默认 0），用于分段读取超长章节' }
          },
          required: ['novel_id', 'chapter_index']
        }
      }
    },
    executor: async ({ novel_id, chapter_index, start }) => {
      const novel = getNovel(novel_id);
      if (!novel) return { error: '小说不存在' };
      const ch = getChapter(novel_id, Number(chapter_index));
      if (!ch) return { error: `第 ${chapter_index} 章不存在` };
      const content = String(ch.content || '');
      if (!content.trim()) return { chapterIndex: ch.chapter_index, title: ch.title, empty: true, note: '该章暂无正文' };
      const offset = Math.max(0, Number(start) || 0);
      const MAX = 6000;
      const slice = content.slice(offset, offset + MAX);
      return {
        chapterIndex: ch.chapter_index,
        title: ch.title,
        wordCount: ch.word_count || content.length,
        truncated: offset + MAX < content.length,
        range: offset === 0 && offset + MAX >= content.length ? '全文' : `字符 ${offset}-${offset + slice.length}`,
        content: slice
      };
    }
  },

  list_shared_characters: {
    needsAuth: false,
    schema: {
      type: 'function',
      function: {
        name: 'list_shared_characters',
        description: '列出跨书可联动的共享角色池，供作者在新书引入联动。',
        parameters: { type: 'object', properties: {} }
      }
    },
    executor: async () => db.prepare('SELECT * FROM shared_characters ORDER BY id').all()
  },

  introduce_shared_character: {
    needsAuth: true,
    schema: {
      type: 'function',
      function: {
        name: 'introduce_shared_character',
        description: '把共享池中的一个角色引入到指定小说，形成跨书联动。',
        parameters: {
          type: 'object',
          properties: {
            novel_id: { type: 'integer', description: '目标小说 ID' },
            shared_id: { type: 'integer', description: '共享角色 ID' }
          },
          required: ['novel_id', 'shared_id']
        }
      }
    },
    executor: async ({ novel_id, shared_id }) => {
      const s = db.prepare('SELECT * FROM shared_characters WHERE id = ?').get(shared_id);
      if (!s) return { error: '共享角色不存在' };
      const info = db.prepare(
        'INSERT INTO characters (novel_id, name, role_type, personality, background, description, avatar_color, shared_id) VALUES (?,?,?,?,?,?,?,?)'
      ).run(novel_id, s.name, s.role_type, s.personality, s.background, s.description, s.avatar_color, s.id);
      return { characterId: info.lastInsertRowid, name: s.name, fromShared: s.id };
    }
  },

  update_outline: {
    needsAuth: true,
    schema: {
      type: 'function',
      function: {
        name: 'update_outline',
        description: '修改指定小说的剧情大纲，不动其他字段。仅当作者明确要求改大纲时调用。',
        parameters: {
          type: 'object',
          properties: {
            novel_id: { type: 'integer', description: '小说 ID' },
            new_outline: { type: 'string', description: '新剧情大纲全文' }
          },
          required: ['novel_id', 'new_outline']
        }
      }
    },
    executor: async ({ novel_id, new_outline }) => {
      const novel = getNovel(novel_id);
      if (!novel) return { error: '小说不存在' };
      db.prepare("UPDATE novels SET outline = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(String(new_outline), novel_id);
      return { ok: true, title: novel.title };
    }
  },

  update_character: {
    needsAuth: true,
    schema: {
      type: 'function',
      function: {
        name: 'update_character',
        description: '按角色名修改指定小说中某角色的字段（personality/background/description/role_type），不动名字。',
        parameters: {
          type: 'object',
          properties: {
            novel_id: { type: 'integer' },
            name: { type: 'string', description: '现有角色名（须精确匹配）' },
            patch: {
              type: 'object',
              description: '要更新的字段（只传要修改的）',
              properties: {
                personality: { type: 'string' },
                background: { type: 'string' },
                description: { type: 'string' },
                role_type: { type: 'string' }
              }
            }
          },
          required: ['novel_id', 'name', 'patch']
        }
      }
    },
    executor: async ({ novel_id, name, patch }) => {
      const c = db.prepare('SELECT * FROM characters WHERE novel_id = ? AND name = ?').get(novel_id, String(name));
      if (!c) return { error: `小说 ${novel_id} 中无名为「${name}」的角色` };
      const sets = [];
      const vals = [];
      for (const f of ['personality', 'background', 'description', 'role_type']) {
        if (patch[f] !== undefined) { sets.push(`${f} = ?`); vals.push(String(patch[f])); }
      }
      if (!sets.length) return { error: 'patch 为空' };
      vals.push(c.id);
      db.prepare(`UPDATE characters SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
      // 同步到 shared_characters 池（防止分叉）
      if (c.shared_id) {
        db.prepare(`UPDATE shared_characters SET ${sets.join(', ')} WHERE id = ?`).run(...vals.slice(0, sets.length), c.shared_id);
      }
      return { ok: true, characterId: c.id };
    }
  },

  request_revise: {
    needsAuth: true,
    schema: {
      type: 'function',
      function: {
        name: 'request_revise',
        description: '触发某小说的方案修订任务（与作者在前端点"提交意见"等价），后端会创建 revise Job。',
        parameters: {
          type: 'object',
          properties: {
            novel_id: { type: 'integer' },
            feedback: { type: 'string', description: '给 AI 的修改意见（作者口头转达的）' }
          },
          required: ['novel_id', 'feedback']
        }
      }
    },
    // executor 仅插入 pending_tool_calls 行供前端授权后通过既有 /plan/revise 路由真正触发；
    // 真正发起 Job 由前端授权通过既有的 SSE 通道完成（避免双重 Job 创建）
    executor: async ({ novel_id, feedback }) => ({ ok: true, hint: '须由前端经 /novels/:id/plan/revise 触发', novel_id, feedback })
  },

  request_generate_chapter: {
    needsAuth: true,
    schema: {
      type: 'function',
      function: {
        name: 'request_generate_chapter',
        description: '触发某小说的下一章生成（与作者在前端点"生成下一章"等价）。',
        parameters: {
          type: 'object',
          properties: {
            novel_id: { type: 'integer' }
          },
          required: ['novel_id']
        }
      }
    },
    executor: async ({ novel_id }) => ({ ok: true, hint: '须由前端经 /novels/:id/chapters/generate 触发', novel_id })
  },

  request_revise_chapter: {
    needsAuth: true,
    schema: {
      type: 'function',
      function: {
        name: 'request_revise_chapter',
        description: '触发某小说指定章节的修改任务（与作者在章节操作面板点"按要求修改"等价）。前端会弹出输入框，待作者确认修改要求后执行。',
        parameters: {
          type: 'object',
          properties: {
            novel_id: { type: 'integer' },
            chapter_index: { type: 'integer', description: '要修改的章节序号' },
            instructions: { type: 'string', description: '作者的修改要求，如"把主角对话改得更强硬""添加一段打斗描写"等' }
          },
          required: ['novel_id', 'chapter_index', 'instructions']
        }
      }
    },
    executor: async ({ novel_id, chapter_index, instructions }) => ({ ok: true, hint: '须由前端经 /novels/:id/chapters/:idx/revise 触发', novel_id, chapter_index, instructions })
  },

  web_search: {
    needsAuth: false,
    schema: {
      type: 'function',
      function: {
        name: 'web_search',
        description: '搜索互联网获取实时信息、最新资讯、技术文档或具体事实。适用于用户询问你不确定的知识、需要查证的信息或需要参考真实素材的场景。不适用于小说创意构思类问题。',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: '搜索关键词，用核心词而非整句' }
          },
          required: ['query']
        }
      }
    },
    executor: async ({ query }) => {
      const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('search_engine');
      const engine = row ? row.value : 'duckduckgo';
      const searxRow = db.prepare('SELECT value FROM settings WHERE key = ?').get('searx_url');
      const searxUrl = searxRow ? searxRow.value : '';
      const bingKeyRow = db.prepare('SELECT value FROM settings WHERE key = ?').get('bing_api_key');
      const bingApiKey = bingKeyRow ? bingKeyRow.value : '';
      const bingEpRow = db.prepare('SELECT value FROM settings WHERE key = ?').get('bing_endpoint');
      const bingEndpoint = bingEpRow ? bingEpRow.value : '';
      const data = await webSearch(query, { engine, searxUrl, bingApiKey, bingEndpoint, count: 8, fetchContent: true });
      return { query: data.query, engine: data.engine, resultCount: data.results.length, results: data.results.slice(0, 5), formatted: formatSearchResults(data) };
    }
  },

  quality_patrol: {
    needsAuth: false,
    schema: {
      type: 'function',
      function: {
        name: 'quality_patrol',
        description: '对某部小说做质量巡检：汇总章节质量指标（章尾钩子达标率/衔接达标率/平均对白占比/平均文笔分/平均重生次数）、逾期未回收伏笔清单（按逾期章数降序）、章节完成进度。用于回答"这本书质量怎么样/有没有坑没填/进度如何"类问题。',
        parameters: {
          type: 'object',
          properties: {
            novel_id: { type: 'integer' }
          },
          required: ['novel_id']
        }
      }
    },
    executor: async ({ novel_id }) => {
      const novel = getNovel(novel_id);
      if (!novel) return { ok: false, error: '小说不存在' };
      const stats = getQualityStats(novel_id);
      const maxIdx = getMaxChapterIndex(novel_id);
      const foreshadows = getOverdueForeshadowStats(novel_id, maxIdx);
      const written = db.prepare("SELECT COUNT(*) n FROM chapters WHERE novel_id = ? AND content != ''").get(novel_id).n;
      const planned = db.prepare("SELECT COUNT(*) n FROM chapters WHERE novel_id = ?").get(novel_id).n;
      // AI 味趋势（v1.4.107 A27）：最近 10 章正文跑本地检测器，与更早章节对比，
      // 命中率上升说明越写越"AI"，提醒作者收紧或换写法
      let aiTrend;
      try {
        const rows = db.prepare("SELECT chapter_index, content FROM chapters WHERE novel_id = ? AND content != '' ORDER BY chapter_index DESC LIMIT 20").all(novel_id);
        if (rows.length >= 4) {
          const calc = (list) => {
            let h = 0;
            for (const r of list) h += (scanAiPatterns(String(r.content)) || []).length;
            return Math.round((h / list.length) * 10) / 10;
          };
          const recent = calc(rows.slice(0, 10));
          const older = calc(rows.slice(10));
          aiTrend = { recent_avg_hits: recent, older_avg_hits: older, note: recent > older * 1.3 && recent > 5 ? '近期章节 AI 味命中率明显上升，建议检查最近使用的文风样本或调高自动润色强度' : '近期 AI 味稳定' };
          // 形容词趋势（v1.4.108）：近 10 章 vs 更早章节的形容词密度
          const adjD = (list) => {
            let n = 0, len = 0;
            for (const r of list) {
              const c = String(r.content);
              len += c.length;
              n += (scanAdjDensity(c) || []).reduce((s, h) => s + (h.count || 0), 0);
            }
            return len > 0 ? Math.round((n / len) * 1000 * 10) / 10 : 0;
          };
          aiTrend.adj_density_recent_per_k = adjD(rows.slice(0, 10));
          aiTrend.adj_density_older_per_k = adjD(rows.slice(10));
          if (aiTrend.adj_density_recent_per_k > aiTrend.adj_density_older_per_k * 1.3 && aiTrend.adj_density_recent_per_k > 8) {
            aiTrend.note += `；形容词密度上升（近 10 章 ${aiTrend.adj_density_recent_per_k}/千字），建议做形容词瘦身`;
          }
        }
      } catch { /* 趋势计算失败不影响巡检主体 */ }
      return {
        ok: true,
        novel: { id: novel.id, title: novel.title, target_chapters: novel.target_chapters },
        progress: { written, planned },
        quality: {
          measured_chapters: stats.chapters,
          hook_rate: `${stats.hookRate}%`,
          junction_rate: `${stats.junctionRate}%`,
          avg_dialog_ratio: `${stats.avgDialogRatio}%`,
          avg_wq_score: stats.avgWqScore,
          avg_rewrites: stats.avgRewrites
        },
        ai_trend: aiTrend,
        foreshadow_overdue: {
          open_total: foreshadows.total,
          overdue_count: foreshadows.overdueCount,
          overdue_top: foreshadows.overdue.slice(0, 5).map((f) => ({ content: String(f.content).slice(60), planted_at: f.chapter_index, overdue_by: f.overdue_by }))
        },
        hint: stats.chapters === 0 ? '本书暂无质量指标（指标随正文生成逐章记录）' : undefined
      };
    }
  },

  outline_doctor: {
    needsAuth: false,
    schema: {
      type: 'function',
      function: {
        name: 'outline_doctor',
        description: '对某部小说的创作方案做结构化体检：分章概要完整度、卷区间覆盖是否连续、黄金三章目标有无、伏笔台账质量（缺埋设/回收点）、强度曲线分布、细纲（场景拍点）生成覆盖。用于回答"这本书的方案有没有毛病/帮我检查一下大纲"。',
        parameters: {
          type: 'object',
          properties: { novel_id: { type: 'integer' } },
          required: ['novel_id']
        }
      }
    },
    executor: async ({ novel_id }) => {
      const novel = getNovel(novel_id);
      if (!novel) return { ok: false, error: '小说不存在' };
      const chapters = db.prepare('SELECT chapter_index, title, summary, beats, intensity FROM chapters WHERE novel_id = ? ORDER BY chapter_index').all(novel_id);
      const target = novel.target_chapters || 20;
      const problems = [];
      const good = [];

      // 1. 分章概要完整度
      const planned = chapters.filter((c) => String(c.status || '') === 'planned');
      const emptySummary = chapters.filter((c) => !String(c.summary || '').trim());
      if (chapters.length === 0) problems.push('方案尚未生成，无任何分章数据');
      else if (chapters.length < target) problems.push(`分章规划只有 ${chapters.length} 章，目标 ${target} 章，缺 ${target - chapters.length} 章`);
      else good.push(`分章规划完整（${chapters.length}/${target}）`);
      if (emptySummary.length) problems.push(`${emptySummary.length} 个章节概要为空（第 ${emptySummary.slice(0, 8).map((c) => c.chapter_index).join('、')}${emptySummary.length > 8 ? '…' : ''} 章），写到这些章会临时现编`);

      // 2. 卷区间覆盖
      const extras = novel.plan_extras || {};
      const vols = Array.isArray(extras.volumes) ? extras.volumes : [];
      if (vols.length) {
        const covered = new Set();
        for (const v of vols) {
          const m = String(v.chapter_range || '').match(/(\d+)\s*[-–~至]\s*(\d+)/);
          if (m) for (let i = Number(m[1]); i <= Number(m[2]); i++) covered.add(i);
        }
        const gaps = [];
        for (let i = 1; i <= target; i++) if (!covered.has(i)) gaps.push(i);
        if (gaps.length) problems.push(`卷区间未覆盖 ${gaps.length} 章（第 ${gaps.slice(0, 10).join('、')}${gaps.length > 10 ? '…' : ''} 章），这些章写作时拿不到"本卷目标"上下文`);
        else good.push(`${vols.length} 个卷区间完整覆盖 1-${target} 章`);
      } else if (chapters.length) {
        problems.push('方案没有卷结构（volumes），长篇建议按 20-40 章分卷以便注入卷目标');
      }

      // 3. 黄金三章
      const g3 = Array.isArray(extras.golden_three) ? extras.golden_three : [];
      if (!g3.length) problems.push('缺少黄金三章目标（前三章是留存关键，建议在方案中明确每章要完成什么');
      else good.push(`黄金三章目标 ${g3.length} 条已就位`);

      // 4. 伏笔台账
      const ledger = Array.isArray(extras.foreshadow_ledger) ? extras.foreshadow_ledger : [];
      const badLedger = ledger.filter((f) => !String(f.plant || '').trim() || !String(f.payoff || '').trim());
      if (ledger.length) {
        if (badLedger.length) problems.push(`伏笔台账 ${badLedger.length}/${ledger.length} 条缺埋设点或回收点，写作时无法注入对应提醒`);
        else good.push(`伏笔台账 ${ledger.length} 条，埋设/回收点齐全`);
      } else {
        problems.push('伏笔台账为空：超过 20 章的长篇建议规划 5-15 条跨章伏笔');
      }

      // 5. 强度曲线
      const intens = chapters.map((c) => Number(c.intensity) || 0).filter((v) => v > 0);
      if (intens.length >= 10) {
        const avg = intens.reduce((a, b) => a + b, 0) / intens.length;
        const highs = intens.filter((v) => v >= 4).length;
        const lows = intens.filter((v) => v <= 2).length;
        if (avg > 3.6) problems.push(`强度曲线偏高（均值 ${avg.toFixed(1)}）：通篇高潮会让读者疲劳`);
        else if (highs === 0 || lows === 0) problems.push(`强度曲线平坦（高潮章 ${highs}、低谷章 ${lows}）：缺少起伏`);
        else good.push(`强度曲线均衡（均值 ${avg.toFixed(1)}，高潮 ${highs} 章 / 低谷 ${lows} 章）`);
      }

      // 6. 细纲覆盖
      const noBeats = chapters.filter((c) => String(c.status || '') === 'planned' && !String(c.beats || '').trim());
      if (planned.length && noBeats.length) {
        problems.push(`${noBeats.length}/${planned.length} 个待写章节缺场景拍点（细纲），正文将按大纲现场生成（质量略低）`);
      } else if (planned.length) {
        good.push('待写章节的场景拍点已全部生成');
      }

      return {
        ok: true,
        novel: { id: novel.id, title: novel.title, target_chapters: target },
        verdict: problems.length === 0 ? 'healthy' : `发现 ${problems.length} 个问题`,
        problems,
        good,
        hint: '修复建议：缺概要/缺细纲可在正文生成前重新生成方案细纲；卷/伏笔/黄金三章问题可通过"调整方案"补充'
      };
    }
  },

  full_check: {
    needsAuth: false,
    schema: {
      type: 'function',
      function: {
        name: 'full_check',
        description: '对某部小说做全书四维体检（伏笔账/角色出场/字数健康/世界观设定），汇总异常清单。比 quality_patrol 范围更广：额外覆盖角色从未出场、字数偏离、设定条目统计与 AI 味抽检。用于"给这本书做个全面体检/有什么隐患"。',
        parameters: {
          type: 'object',
          properties: { novel_id: { type: 'integer' } },
          required: ['novel_id']
        }
      }
    },
    executor: async ({ novel_id }) => {
      const novel = getNovel(novel_id);
      if (!novel) return { ok: false, error: '小说不存在' };
      const written = db.prepare("SELECT chapter_index, title, content, word_count FROM chapters WHERE novel_id = ? AND content != '' ORDER BY chapter_index").all(novel_id);
      const maxIdx = getMaxChapterIndex(novel_id);
      const report = { foreshadow: null, characters: null, wordCount: null, worldSettings: null, aiFlavor: null };

      // 维度1：伏笔账
      const fs = getOverdueForeshadowStats(novel_id, maxIdx);
      report.foreshadow = {
        open: fs.total,
        overdue: fs.overdueCount,
        top_overdue: fs.overdue.slice(0, 3).map((f) => ({ content: String(f.content).slice(50), overdue_by: f.overdue_by }))
      };

      // 维度2：角色出场（正文从未提及的名字）
      const chars = db.prepare('SELECT name, role_type FROM characters WHERE novel_id = ?').all(novel_id);
      if (written.length && chars.length) {
        const corpus = written.map((c) => c.content).join('\n');
        const neverAppear = chars.filter((c) => c.name && c.name.length >= 2 && !corpus.includes(c.name));
        report.characters = {
          total: chars.length,
          never_appeared: neverAppear.slice(0, 8).map((c) => ({ name: c.name, role_type: c.role_type })),
          note: neverAppear.length ? `${neverAppear.length} 个角色规划后从未在正文出现（可能在后文出场，也可能是方案废案）` : '所有角色均已在正文出场'
        };
      }

      // 维度3：字数健康（偏离目标 ±40%）
      const targetW = novel.chapter_word_count || 2000;
      const deviants = written
        .filter((c) => (c.word_count || 0) > 500 && Math.abs((c.word_count || 0) - targetW) > targetW * 0.4)
        .map((c) => ({ chapter: c.chapter_index, words: c.word_count, delta: c.word_count > targetW ? `+${c.word_count - targetW}` : `${c.word_count - targetW}` }));
      report.wordCount = {
        target: targetW,
        written_chapters: written.length,
        total_words: written.reduce((s, c) => s + (c.word_count || 0), 0),
        deviant_count: deviants.length,
        deviants: deviants.slice(0, 6)
      };

      // 维度4：世界观设定
      const ws = db.prepare('SELECT category, COUNT(*) n FROM world_settings WHERE novel_id = ? GROUP BY category').all(novel_id);
      report.worldSettings = {
        total: ws.reduce((s, r) => s + r.n, 0),
        by_category: ws.map((r) => `${r.category}:${r.n}`).join('、'),
        note: ws.length === 0 ? '无世界设定条目，建议补齐力量体系/地理/组织等设定以稳定正文一致性' : undefined
      };

      // 维度5：AI 味抽检（最近 5 章正文跑本地检测器）
      if (written.length) {
        const recent = written.slice(-5);
        let hits = 0;
        let punctHits = 0;
        const adjBreakdown = {};
        for (const c of recent) {
          const chHits = scanAiPatterns(String(c.content)) || [];
          hits += chHits.length;
          punctHits += (scanAiPunctuation(String(c.content)) || []).length;
          // 形容词专项分类统计（v1.4.108）：识别修饰过载的重灾区
          for (const h of chHits) {
            const m = String(h.word).match(/形容词密度|定语链|套版修饰|"是……的"|"地"字状语|"X而Y"|"又X又Y"|"感到\+修饰"|三连"而"/);
            if (m) adjBreakdown[m[0]] = (adjBreakdown[m[0]] || 0) + h.count;
          }
        }
        const adjTop = Object.entries(adjBreakdown).sort((a, b) => b[1] - a[1]);
        report.aiFlavor = {
          sampled_chapters: recent.map((c) => c.chapter_index), pattern_hits: hits, punctuation_hits: punctHits,
          adjective_breakdown: adjTop.slice(0, 4).map(([k, v]) => `${k}×${v}`),
          note: hits > 20 ? '抽检命中偏多，建议对高命中章节做"去AI味润色"' : '抽检命中在正常范围',
          adj_note: adjTop.length && adjTop[0][1] >= 6 ? `形容词修饰过载明显（${adjTop[0][0]}×${adjTop[0][1]}），建议对相关章节做"形容词瘦身"润色` : undefined
        };
      }

      const alerts = [];
      if (report.foreshadow.overdue > 0) alerts.push(`${report.foreshadow.overdue} 条伏笔逾期未回收`);
      if (report.characters?.never_appeared?.length) alerts.push(`${report.characters.never_appeared.length} 个角色从未出场`);
      if (report.wordCount.deviant_count > 0) alerts.push(`${report.wordCount.deviant_count} 章字数偏离目标超 40%`);
      if (report.worldSettings.total === 0) alerts.push('世界设定为空');
      return { ok: true, novel: { id: novel.id, title: novel.title }, alerts, report };
    }
  },
  style_match: {
    needsAuth: false,
    schema: {
      type: 'function',
      function: {
        name: 'style_match',
        description: '把某本书最近正文的文风 DNA 与该小说绑定的启用的目标风格 DNA 逐维对比，输出偏差最大的维度和具体调整建议。用于"这本书像不像目标风格/文风偏了哪里/怎么调"。需要小说已绑定风格库且正文至少 3 章。',
        parameters: {
          type: 'object',
          properties: {
            novel_id: { type: 'integer', description: '小说 ID' },
            chapter_count: { type: 'integer', description: '取最近 N 章正文做样本，默认 5' }
          },
          required: ['novel_id']
        }
      }
    },
    executor: async ({ novel_id, chapter_count }) => {
      const novel = getNovel(novel_id);
      if (!novel) return { ok: false, error: '小说不存在' };
      // 绑定检查在前：先告诉用户缺什么配置，再谈样本量。
      // style_ids 存量数据可能是 '' 或 '3,7' 逗号串（级联清理路径），都要兼容
      const rawStyleIds = String(novel.style_ids || '').trim();
      const styleIds = rawStyleIds.startsWith('[')
        ? (() => { try { return JSON.parse(rawStyleIds); } catch { return []; } })()
        : rawStyleIds.split(',').map((x) => Number(x.trim())).filter(Boolean);
      if (!Array.isArray(styleIds) || !styleIds.length) return { ok: false, error: '该小说未绑定风格库。先在"风格库"页面分析并绑定至少一个风格' };
      // styles 表无 status 列：以 style_dna 是否已产出判断"学习完成"
      const targetDnaList = styleIds
        .map((sid) => db.prepare('SELECT id, name, style_dna FROM styles WHERE id = ? AND style_dna IS NOT NULL AND style_dna != ?').get(Number(sid), ''))
        .filter(Boolean);
      if (!targetDnaList.length) return { ok: false, error: '绑定的风格还没有学习完成（或风格已删除），等风格分析完成后再试' };

      const n = Math.max(1, Math.min(20, Number(chapter_count) || 5));
      const written = db.prepare("SELECT content FROM chapters WHERE novel_id = ? AND content != '' ORDER BY chapter_index DESC LIMIT ?").all(novel_id, n);
      if (written.length < 3) return { ok: false, error: `正文不足 3 章（当前 ${written.length} 章），DNA 对比没有统计意义，先多写几章` };

      const { computeStyleDNA, mergeDNA, compareDNA, buildDNAPolishInstructions } = await import('./style_dna.js');
      const targets = targetDnaList.map((s) => ({ ...JSON.parse(s.style_dna || '{}'), _name: s.name })).filter((d) => d.avg_sentence_length != null);
      if (!targets.length) return { ok: false, error: '绑定风格的 DNA 数据为空，请重新分析风格' };
      const merged = targets.length === 1 ? targets[0] : mergeDNA(targets);
      const targetName = targets.map((t) => t._name).join(' + ');

      const actualText = written.reverse().map((c) => c.content).join('\n');
      const actual = computeStyleDNA(actualText);
      if (!actual) return { ok: false, error: '正文样本无法计算 DNA' };

      const comparison = compareDNA(merged, actual);
      const similarity = comparison.summary?.similarity ?? comparison.similarity ?? null;
      const topDeviations = (comparison.details || [])
        .filter((d) => d.deviation >= 20)
        .sort((a, b) => b.deviation - a.deviation)
        .slice(0, 5);

      return {
        ok: true,
        novel: { id: novel.id, title: novel.title },
        target_style: targetName,
        sampled_chapters: n,
        similarity,
        verdict: similarity == null ? '无法计算相似度' : similarity >= 75 ? '文风贴合度较高，维持现状即可' : similarity >= 60 ? '文风大体接近，以下维度需要微调' : '文风偏差明显，按下列建议调整后重跑对比',
        top_deviations: topDeviations.map((d) => ({
          dimension: d.label,
          target: d.target,
          actual: d.actual,
          deviation: d.deviation,
          direction: d.direction,
          suggestion: buildDNAPolishInstructions({ details: [d] }) || ''
        })),
        polish_instructions: buildDNAPolishInstructions(comparison) || ''
      };
    }
  }
};

export function getToolSchemas() {
  return Object.values(toolRegistry).map((t) => t.schema);
}

export function schemasFor(names) {
  return names.map((n) => toolRegistry[n]?.schema).filter(Boolean);
}
