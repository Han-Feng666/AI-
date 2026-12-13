import { db } from './db.js';
import { getNovel, getCharacters, getRelationships, getChapters, getChapter, getMaxChapterIndex, scanAiPatterns, scanAiPunctuation, scanAdjDensity } from './lib.js';
import { getQualityStats } from './db.js';
import { getOverdueForeshadowStats } from './memory.js';
import { getActiveJobByNovel } from './jobs.js';
import { webSearch, formatSearchResults } from './web_search.js';
import { runSelfModify, applySelfPatch } from './self_upgrade.js';
import { installFromGit, listInstalled, aggregatePlugins, installPlugin, uninstallPlugin } from './plugin_store.js';

// v1.4.162（用户实报"让总管删掉女主和万古前剑修的设定，它换成'念念不忘/故交'换说法保留；
// 授权五次设定都没真正修改"）：删除验证机制——作者明令删除的设定，
// 修改后新文本必须零残留（实体词+一切变体指称），换说法保留=没删，拒绝落库。
// verifyRemoval 返回残留词数组（空=通过）。LLM 调用时填 remove_keywords（要删
// 设定的实体名+变体指称），executor 机械验证兜底——LLM 换说法逃不过关键词零残留检查
export function verifyRemoval(newText, removeKeywords) {
  const t = String(newText || '');
  const kws = Array.isArray(removeKeywords) ? removeKeywords : [];
  const residue = [];
  for (const raw of kws) {
    const k = String(raw || '').trim();
    // 单字词误伤率高（"剑"可出现在别处），要求 >=2 字
    if (k.length < 2) continue;
    if (t.includes(k)) residue.push(k);
  }
  return residue;
}

export function removalError(residue, fieldLabel) {
  return {
    error: `删除不彻底：新${fieldLabel}中仍含有要求删除的设定关键词（${residue.join('、')}）。`
      + '作者要求删除某设定时，必须把该设定的实体（人名/物名/事件）及其一切变体描述'
      + '（如"故交""念念不忘""旧识""等他归来"等情感连接的换说法）全部清除，禁止换一种说法保留残余。'
      + '请重新生成修改内容，确保上述关键词在新文本中零出现后再提交。'
  };
}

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
        description: '修改指定小说的剧情大纲，不动其他字段。仅当作者明确要求改大纲时调用。作者要求"删除某设定"时必须填 remove_keywords 并保证新大纲零残留。',
        parameters: {
          type: 'object',
          properties: {
            novel_id: { type: 'integer', description: '小说 ID' },
            new_outline: { type: 'string', description: '新剧情大纲全文' },
            remove_keywords: { type: 'array', items: { type: 'string' }, description: '本次要彻底删除的设定的关键词（实体名+一切变体指称）。作者要求删除设定时必填；执行端会验证新大纲中这些词零出现，残留即拒绝' }
          },
          required: ['novel_id', 'new_outline']
        }
      }
    },
    executor: async ({ novel_id, new_outline, remove_keywords }) => {
      const novel = getNovel(novel_id);
      if (!novel) return { error: '小说不存在' };
      const newText = String(new_outline || '');
      // v1.4.162 删除验证：明令删除的设定零残留，换说法保留=没删
      if (Array.isArray(remove_keywords) && remove_keywords.length) {
        const residue = verifyRemoval(newText, remove_keywords);
        if (residue.length) return removalError(residue, '大纲');
      }
      db.prepare("UPDATE novels SET outline = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(newText, novel_id);
      return { ok: true, title: novel.title };
    }
  },

  // v1.4.158（用户实报"灵感想法框还是第一版设定"）：总管此前只有 update_outline
  // （改大纲）和 update_character（改角色），没有任何工具能写 novels.concept——
  // 作者和总管聊设定、授权修改的都是大纲，创作设置页灵感框（concept）自建书后
  // 永远不变，作者以为修改没生效
  update_concept: {
    needsAuth: true,
    schema: {
      type: 'function',
      function: {
        name: 'update_concept',
        description: '修改指定小说的"灵感想法"（创作设置页灵感框里的核心设定）。作者聊完设定说"把灵感想法/核心设定更新"时调用；改大纲用 update_outline，两者是不同字段。作者要求"删除某设定"时必须填 remove_keywords 并保证新文本零残留。',
        parameters: {
          type: 'object',
          properties: {
            novel_id: { type: 'integer', description: '小说 ID' },
            new_concept: { type: 'string', description: '新灵感想法/核心设定全文' },
            remove_keywords: { type: 'array', items: { type: 'string' }, description: '本次要彻底删除的设定的关键词（实体名+一切变体指称，如人名/称谓/情感连接词）。作者要求删除设定时必填；执行端会验证新文本中这些词零出现，残留即拒绝' }
          },
          required: ['novel_id', 'new_concept']
        }
      }
    },
    executor: async ({ novel_id, new_concept, remove_keywords }) => {
      const novel = getNovel(novel_id);
      if (!novel) return { error: '小说不存在' };
      const newText = String(new_concept || '');
      // v1.4.162 删除验证：明令删除的设定零残留，换说法保留=没删
      if (Array.isArray(remove_keywords) && remove_keywords.length) {
        const residue = verifyRemoval(newText, remove_keywords);
        if (residue.length) return removalError(residue, '灵感想法');
      }
      db.prepare("UPDATE novels SET concept = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(newText, novel_id);
      return { ok: true, title: novel.title };
    }
  },

  update_character: {
    needsAuth: true,
    schema: {
      type: 'function',
      function: {
        name: 'update_character',
        description: '按角色名修改指定小说中某角色的字段（personality/background/description/role_type），不动名字。作者要求"删除某设定"时必须填 remove_keywords 并保证改后字段零残留。',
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
            },
            remove_keywords: { type: 'array', items: { type: 'string' }, description: '本次要彻底删除的设定的关键词（实体名+一切变体指称）。作者要求删除设定时必填；执行端会验证改后字段中这些词零出现，残留即拒绝' }
          },
          required: ['novel_id', 'name', 'patch']
        }
      }
    },
    executor: async ({ novel_id, name, patch, remove_keywords }) => {
      const c = db.prepare('SELECT * FROM characters WHERE novel_id = ? AND name = ?').get(novel_id, String(name));
      if (!c) return { error: `小说 ${novel_id} 中无名为「${name}」的角色` };
      const sets = [];
      const vals = [];
      for (const f of ['personality', 'background', 'description', 'role_type']) {
        if (patch[f] !== undefined) { sets.push(`${f} = ?`); vals.push(String(patch[f])); }
      }
      if (!sets.length) return { error: 'patch 为空' };
      // v1.4.162 删除验证：改后字段拼成全文验证零残留（换说法保留=没删）
      if (Array.isArray(remove_keywords) && remove_keywords.length) {
        const patchedBlob = Object.entries(patch)
          .filter(([f]) => ['personality', 'background', 'description', 'role_type'].includes(f))
          .map(([, v]) => String(v)).join('\n');
        const residue = verifyRemoval(patchedBlob, remove_keywords);
        if (residue.length) return removalError(residue, '角色字段');
      }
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

  // v1.4.151 聊天→生成闭环（用户需求：和总管聊完想法，总管主动询问是否生成灵感/方案，
  // 作者同意后触发；不满意继续聊继续完善，可再次触发）
  request_generate_ideas: {
    needsAuth: true,
    schema: {
      type: 'function',
      function: {
        name: 'request_generate_ideas',
        description: '用聊天中完善好的小说想法生成一批灵感想法（与作者在灵感页点"开始生成"等价），前端会跳转灵感页自动开始。',
        parameters: {
          type: 'object',
          properties: {
            seed: { type: 'string', description: '聊天中完善好的完整想法：开头、结尾、主角设定、金手指、主线方向、作者的硬性约束——逐条整理，全文保留，不要压缩省略' },
            genres: { type: 'array', items: { type: 'string' }, description: '题材勾选（可选，如 ["玄幻","穿书反派"]），未讨论题材时省略' }
          },
          required: ['seed']
        }
      }
    },
    // executor 轻量标记：真正生成由前端授权通过 /ideas 通道触发（灵感生成是长任务流式通道）
    executor: async ({ seed, genres }) => ({ ok: true, hint: '须由前端经 /ideas 触发', seed, genres })
  },

  request_generate_plan: {
    needsAuth: true,
    schema: {
      type: 'function',
      function: {
        name: 'request_generate_plan',
        description: '用聊天中完善好的小说想法直接创建作品并生成创作方案（与作者在灵感页选中创意后"直接生成方案"等价），前端会创建新书并自动开始生成方案。',
        parameters: {
          type: 'object',
          properties: {
            seed: { type: 'string', description: '聊天中完善好的完整想法：开头、结尾、主角设定、金手指、主线方向、作者的硬性约束——逐条整理，全文保留，不要压缩省略' },
            title: { type: 'string', description: '作品书名：优先用作者在聊天中起的名字；作者没起过就从想法中提炼一个贴切的' },
            genres: { type: 'array', items: { type: 'string' }, description: '题材勾选（可选），未讨论题材时省略' },
            target_chapters: { type: 'number', description: '作者在聊天中定下的目标章节数（可选）：如作者说要写一两千章的超长篇就传对应数字（如 1200、2000），作者没提章数时省略。严禁擅自压缩作者定的篇幅' }
          },
          required: ['seed', 'title']
        }
      }
    },
    // executor 轻量标记：建书与方案生成由前端授权后经 createNovel + /novels/:id/plan 触发。
    // 空 seed 校验：XML 调用模式解析长 seed 失败时 args 会缺 seed——空种子建书会得到
    // 灵感框为空的书（用户实报"灵感想法框是空的"），执行时明确报错引导总管重新整理
    executor: async ({ seed, title, genres, target_chapters }) => {
      if (!String(seed || '').trim()) {
        return { error: 'seed 为空：请把聊天中完善好的完整结论（开头、结尾、主角设定、金手指、主线、硬性约束）逐条整理成 seed 重新调用，不要压缩省略' };
      }
      return { ok: true, hint: '须由前端建书并触发方案生成', seed, title, genres, target_chapters };
    }
  },

  // v1.4.152（用户实报"AI 总管改不了章数，只能手动加"）：修改目标章节数——
  // 直接落库 novels.target_chapters，作者后续生成章节/扩章都按新目标走
  update_target_chapters: {
    needsAuth: true,
    schema: {
      type: 'function',
      function: {
        name: 'update_target_chapters',
        description: '修改一本书的目标章节数（作者说"把这本书加到 500 章/扩到一千章/改章数"时用）。',
        parameters: {
          type: 'object',
          properties: {
            novel_id: { type: 'number', description: '目标小说 ID' },
            target_chapters: { type: 'number', description: '新的目标章节数（1-2000）：作者说要多少章就是多少，严禁擅自压缩' },
            reason: { type: 'string', description: '改动原因（可选），来自作者的原话' }
          },
          required: ['novel_id', 'target_chapters']
        }
      }
    },
    executor: async ({ novel_id, target_chapters, reason }) => {
      const id = Number(novel_id);
      const n = getNovel(id);
      if (!n) return { error: '小说不存在：' + id };
      const t = Math.max(1, Math.min(2000, Number(target_chapters) || 0));
      if (!t) return { error: '目标章节数无效' };
      db.prepare('UPDATE novels SET target_chapters = ? WHERE id = ?').run(t, id);
      return { ok: true, novel_id: id, old_target: n.target_chapters, new_target: t, reason: reason || '' };
    }
  },

  // v1.4.153（用户需求）：总管读取 txt 文件与库内书籍原文——用户导书进风格库/
  // 知识学习库后，总管此前只见提炼分析（套路/DNA），对整本书剧情没有认知，
  // 参考借鉴无从谈起。读取原文后可真正讨论剧情、提炼可借鉴点
  // （借鉴规则：剧情可借鉴须改编，人名严禁照搬，地名/势力名可沿用）
  read_txt_file: {
    needsAuth: false,
    schema: {
      type: 'function',
      function: {
        name: 'read_txt_file',
        description: '读取本地 txt 文件内容（分页）。作者让你"读一下这本书/看看这个 txt"时调用：拿到文本后可总结剧情、提炼可借鉴的写法。文件很大时分多次读（用返回的 next_offset 续读）。',
        parameters: {
          type: 'object',
          properties: {
            file_path: { type: 'string', description: 'txt 文件的本地路径（须 .txt 后缀）' },
            offset: { type: 'number', description: '起始字符位置（默认 0 从头读），续读时用上次返回的 next_offset' },
            length: { type: 'number', description: '本次读取的字符数（默认 6000，上限 12000）' }
          },
          required: ['file_path']
        }
      }
    },
    executor: async ({ file_path, offset, length }) => {
      const p = String(file_path || '').trim();
      if (!p) return { error: 'file_path 不能为空' };
      if (!/\.txt$/i.test(p)) return { error: '只能读取 .txt 文件（路径须以 .txt 结尾）' };
      let fsMod;
      try { fsMod = await import('node:fs'); } catch { return { error: '文件系统不可用' }; }
      let text = '';
      try {
        text = fsMod.readFileSync(p, 'utf8');
      } catch (e) {
        return { error: `读取失败：${e?.message || e}——检查路径是否正确、文件是否存在` };
      }
      const total = text.length;
      const off = Math.max(0, Math.floor(Number(offset) || 0));
      const len = Math.min(12000, Math.max(500, Math.floor(Number(length) || 6000)));
      const slice = text.slice(off, off + len);
      return {
        path: p,
        total_chars: total,
        offset: off,
        returned_chars: slice.length,
        next_offset: off + slice.length < total ? off + slice.length : null,
        content: slice
      };
    }
  },

  read_knowledge_book: {
    needsAuth: false,
    schema: {
      type: 'function',
      function: {
        name: 'read_knowledge_book',
        description: '读取知识学习库/风格库中已导入书籍的原文（分页）。作者想讨论某本书的剧情、让你学习/参考某本书时调用：不带 id 时先列出库内全部书籍（标题/题材/字数/学习状态），再用 id 分段读原文。读完可向作者总结剧情走向、提炼可借鉴的桥段与写法（借鉴剧情须改编融合，人名严禁照搬，地名/势力名可沿用）。',
        parameters: {
          type: 'object',
          properties: {
            source: { type: 'string', description: '书库：knowledge（知识学习库，默认）或 style（风格库）' },
            id: { type: 'number', description: '书籍 ID（列表返回的 id）。缺省时返回书单' },
            offset: { type: 'number', description: '起始字符位置（默认 0 从头读），续读时用上次返回的 next_offset' },
            length: { type: 'number', description: '本次读取字符数（默认 6000，上限 12000）' }
          }
        }
      }
    },
    executor: async ({ source, id, offset, length }) => {
      const src = String(source || 'knowledge').trim().toLowerCase() === 'style' ? 'style' : 'knowledge';
      const off = Math.max(0, Math.floor(Number(offset) || 0));
      const len = Math.min(12000, Math.max(500, Math.floor(Number(length) || 6000)));
      // 书单模式
      if (!id) {
        if (src === 'style') {
          const styles = db.prepare('SELECT id, name, notes FROM styles ORDER BY created_at DESC').all();
          return { source: 'style', hint: '风格库书单如下。用 id + source="style" 读取原文。', books: styles.map((s) => ({ id: s.id, title: s.name, notes: String(s.notes || '').slice(0, 80) })) };
        }
        const rows = db.prepare('SELECT id, title, genre, author, total_words, status FROM knowledge_corpora ORDER BY created_at DESC').all();
        return { source: 'knowledge', hint: '知识学习库书单如下。用 id 读取原文（learning 状态的书原文可能不完整）。', books: rows.map((r) => ({ id: r.id, title: r.title, genre: r.genre, author: r.author, total_words: r.total_words, status: r.status })) };
      }
      const bookId = Number(id);
      // 读原文：知识库走 chunks 定位拼接（v1.4.155 性能修复：原实现每次调用全量
      // SELECT+join 整本书再 slice——几百万字的书每次啃书都全文拼接，CPU/内存
      // 白耗且阻塞事件循环。改为按 offset 累积长度定位起始 chunk，只拼需要的段）
      let text = '';
      let meta = null;
      if (src === 'style') {
        // v1.4.160（审查 #14）：DB 侧 substr 截页——原实现把整本 source_text 拉进
        // 内存再 JS slice，风格库大书每次啃书都全量传输。substr 按字符语义与 JS 一致
        const row = db.prepare('SELECT id, name, notes, substr(source_text, ?, ?) AS seg, length(source_text) AS total_chars FROM styles WHERE id = ?').get(off + 1, len, bookId);
        if (!row) return { error: '风格库中不存在该书籍：' + bookId };
        meta = { source: 'style', id: row.id, title: row.name, notes: String(row.notes || '').slice(0, 120), total_chars: row.total_chars };
        text = String(row.seg || '');
      } else {
        const row = db.prepare('SELECT id, title, genre, author, total_words, status FROM knowledge_corpora WHERE id = ?').get(bookId);
        if (!row) return { error: '知识学习库中不存在该书籍：' + bookId };
        meta = { source: 'knowledge', id: row.id, title: row.title, genre: row.genre, author: row.author, total_words: row.total_words, status: row.status };
        const chunks = db.prepare('SELECT chunk_index, text FROM knowledge_samples WHERE corpus_id = ? ORDER BY chunk_index').all(bookId);
        // 累积长度定位：找到 offset 落在哪个 chunk，从那里取到 offset+length
        let acc = 0;
        for (const c of chunks) {
          const t = String(c.text || '');
          if (acc + t.length > off) {
            text += t.slice(Math.max(0, off - acc), off + len - acc);
          }
          acc += t.length;
          if (text.length >= len) break;
        }
        text = text.slice(0, len);
        meta.total_chars = acc;
      }
      if (!text.trim()) {
        if (meta.total_chars && off >= meta.total_chars) {
          return { ...meta, total_chars: meta.total_chars, offset: off, returned_chars: 0, next_offset: null, content: '', hint: '已读到书末（offset 超出全书长度），无更多内容' };
        }
        return { error: '该书原文为空（可能尚未学习完成或导入时未存原文）', book: meta };
      }
      const total = meta.total_chars || text.length;
      const slice = text;
      return {
        ...meta,
        total_chars: total,
        offset: off,
        returned_chars: slice.length,
        next_offset: off + slice.length < total ? off + slice.length : null,
        content: slice
      };
    }
  },

  // v1.4.151 总管自我升级（用户需求：聊需求 → 总管改代码生成补丁 → 自己应用更新重启）。
  // 改（self_modify）与装（apply_self_upgrade）两次授权分离；改只能动 server/src 的
  // 小文件（≤500 行）且逐文件 node --check；装走 applyPatch（自动备份）
  self_modify: {
    needsAuth: true,
    schema: {
      type: 'function',
      function: {
        name: 'self_modify',
        description: '修改本软件自身的后端源码并生成升级补丁（仅暂存，不应用——应用需另调 apply_self_upgrade 并再次获得作者授权）。只支持 server/src 下 ≤500 行的 JS 文件；超大文件/前端/新依赖会明确拒绝。调用前先把作者的修改需求整理成清晰的 instructions。',
        parameters: {
          type: 'object',
          properties: {
            instructions: { type: 'string', description: '作者的修改需求：改什么、怎么改，含全部必要细节（需求不清时先和作者聊清再调）' },
            target_files: { type: 'array', items: { type: 'string' }, description: '目标源文件相对路径（可选，如 ["updater.js"]——作者或你明确知道改哪个文件时点名；省略时自动挑选）' }
          },
          required: ['instructions']
        }
      }
    },
    executor: async ({ instructions, target_files }) => runSelfModify(instructions, target_files)
  },

  apply_self_upgrade: {
    needsAuth: true,
    schema: {
      type: 'function',
      function: {
        name: 'apply_self_upgrade',
        description: '应用最近一次 self_modify 生成的自我升级补丁并自动重启软件（旧文件自动备份）。调用前必须向作者确认——应用后软件立即重启。若暂存补丁已失效或不存在会明确报错。',
        parameters: {
          type: 'object',
          properties: {}
        }
      }
    },
    executor: async () => {
      const r = await applySelfPatch();
      if (r.ok) {
        // 给授权响应 3 秒送达时间，再触发重启（exit 43 → Electron relaunch）
        setTimeout(() => process.exit(43), 3000);
      }
      return r;
    }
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
  },

  // v1.5.1 插件管理：作者把 Git 项目链接发给总管，总管下载安装（像 code 工装插件一样）
  install_from_git: {
    needsAuth: false,
    schema: {
      type: 'function',
      function: {
        name: 'install_from_git',
        description: '从 GitHub/gitee 项目地址下载安装插件或技能。支持两种仓库形态：根目录有 market.json 的市场仓库（自动加为市场源并安装全部插件：写作技能/文风包/毒点规则包/知识资料包）；或含若干 .md 技能文件（SKILL.md 格式）的技能仓库（全部导入技能库）。作者发来一个 Git 仓库链接让你"装这个"时用此工具。',
        parameters: {
          type: 'object',
          properties: {
            url: { type: 'string', description: 'GitHub/gitee 仓库地址，如 https://github.com/xxx/yyy' }
          },
          required: ['url']
        }
      }
    },
    executor: async ({ url }) => {
      if (!url) return { error: '请提供仓库地址' };
      return installFromGit(url);
    }
  },

  list_plugins: {
    needsAuth: false,
    schema: {
      type: 'function',
      function: {
        name: 'list_plugins',
        description: '列出市场插件（含安装状态）或已安装插件。作者问"市场里有什么"/"装了哪些插件"时用。',
        parameters: {
          type: 'object',
          properties: {
            mode: { type: 'string', enum: ['market', 'installed'], description: 'market=浏览市场（可带 kw/type 过滤），installed=已安装清单' },
            kw: { type: 'string', description: '市场模式下的关键词过滤（可选）' },
            type: { type: 'string', enum: ['technique', 'style', 'poison', 'knowledge'], description: '市场模式下的类型过滤（可选）' }
          }
        }
      }
    },
    executor: async ({ mode = 'market', kw = '', type = '' }) => {
      if (mode === 'installed') {
        const list = listInstalled();
        return { count: list.length, plugins: list.map((p) => ({ plugin_id: p.plugin_id, type: p.type, name: p.name, version: p.version, source: p.source_name || '' })) };
      }
      const list = aggregatePlugins(kw, type);
      return {
        count: list.length,
        plugins: list.map((p) => ({
          plugin_id: p.plugin_id, type: p.type, name: p.name, version: p.version,
          description: (p.description || '').slice(0, 80),
          source_id: p.source_id, source_name: p.source_name,
          installed: p.installed, updatable: p.updatable
        }))
      };
    }
  },

  install_plugin: {
    needsAuth: false,
    schema: {
      type: 'function',
      function: {
        name: 'install_plugin',
        description: '从已添加的市场源安装一个插件（需先有市场源：作者发过 Git 链接装过，或在插件市场页添加过源）。作者指定装某个插件（"把那个毒点包装上"）时用。',
        parameters: {
          type: 'object',
          properties: {
            plugin_id: { type: 'string', description: '插件 ID（从 list_plugins 拿到）' },
            source_id: { type: 'integer', description: '源 ID（从 list_plugins 拿到；缺省则自动在所有源里找）' }
          },
          required: ['plugin_id']
        }
      }
    },
    executor: async ({ plugin_id, source_id }) => {
      if (!plugin_id) return { error: '缺少 plugin_id' };
      if (source_id) return installPlugin(Number(source_id), plugin_id);
      // 缺省：在所有源中找该插件
      const all = aggregatePlugins('', '');
      const hit = all.find((p) => p.plugin_id === plugin_id);
      if (!hit) return { error: `所有源中都找不到插件「${plugin_id}」，先 list_plugins 看看，或让作者发仓库地址用 install_from_git` };
      return installPlugin(hit.source_id, plugin_id);
    }
  },

  uninstall_plugin: {
    needsAuth: false,
    schema: {
      type: 'function',
      function: {
        name: 'uninstall_plugin',
        description: '卸载一个已安装的插件或 Git 导入的技能（从写作链路移除，选用的书籍引用同步清理）。',
        parameters: {
          type: 'object',
          properties: {
            plugin_id: { type: 'string', description: '插件 ID（从 list_plugins(mode=installed) 拿到）' }
          },
          required: ['plugin_id']
        }
      }
    },
    executor: async ({ plugin_id }) => {
      if (!plugin_id) return { error: '缺少 plugin_id' };
      return uninstallPlugin(plugin_id);
    }
  }
};

export function getToolSchemas() {
  return Object.values(toolRegistry).map((t) => t.schema);
}

export function schemasFor(names) {
  return names.map((n) => toolRegistry[n]?.schema).filter(Boolean);
}
