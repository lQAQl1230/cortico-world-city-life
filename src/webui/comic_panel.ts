/**
 * Client-side Four-Panel Memory Comic Album & HTML5 Canvas 2x2 / 1x4 PNG Compositor
 * for Coopanion City Life WebUI (zero innerHTML, zero Python/native dependencies).
 */
import type { ComicRecord } from '../image_studio.ts';

export interface ComicPanelCandidate {
  event_id: string;
  date: string;
  title: string;
  summary: string;
  poi_name: string;
  mood: string;
}

export interface ComicPanelHost {
  container: HTMLElement;
  characterName: string;
  candidates: ComicPanelCandidate[];
  comics: ComicRecord[];
  weeklyQuota: number;
  runComic: (payload: Record<string, unknown>, okMsg?: string) => Promise<boolean>;
  loadMediaBlob: (fileName: string) => Promise<Blob>;
}

function mk<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const ch of String(text || '').trim()) {
    if (ch === '\n') {
      if (cur) lines.push(cur);
      cur = '';
      continue;
    }
    const test = cur + ch;
    if (ctx.measureText(test).width <= maxW || !cur) {
      cur = test;
    } else {
      lines.push(cur);
      cur = ch;
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 3);
}

async function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片解码失败')); };
    img.src = url;
  });
}

function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, dx: number, dy: number, dw: number, dh: number): void {
  const scale = Math.max(dw / img.width, dh / img.height);
  const sw = dw / scale;
  const sh = dh / scale;
  const sx = (img.width - sw) / 2;
  const sy = (img.height - sh) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

async function composeComicToDataUrl(
  comic: ComicRecord,
  characterName: string,
  loadMediaBlob: (fileName: string) => Promise<Blob>,
): Promise<string> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 不可用');
  const fontFamily = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
  const paper = '#FAF6EE';
  const ink = '#322E28';
  const sage = '#4E7A5B';

  if (comic.mode === 'cloud_direct' && comic.direct_file) {
    canvas.width = 1280;
    canvas.height = 1420;
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = ink;
    ctx.font = `bold 36px ${fontFamily}`;
    ctx.fillText(`《${comic.title}》`, 48, 66);
    ctx.fillStyle = '#787064';
    ctx.font = `20px ${fontFamily}`;
    ctx.fillText(`${comic.date} · ${characterName} · ${comic.poi_name}`, 48, 102);
    const img = await blobToImage(await loadMediaBlob(comic.direct_file));
    drawCover(ctx, img, 48, 130, 1184, 1184);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 4;
    ctx.strokeRect(48, 130, 1184, 1184);
    ctx.fillStyle = '#878074';
    ctx.font = `20px ${fontFamily}`;
    ctx.fillText('四格回忆漫画册 · 云端直出模式', 48, 1372);
    return canvas.toDataURL('image/png');
  }

  const isStrip = comic.layout === '1x4';
  const pw = 640;
  const ph = 480;
  const pad = 48;
  const gap = 32;
  const top = 126;
  const bubH = 104;
  const sideW = 280;
  canvas.width = isStrip ? (pad * 2 + pw + sideW) : (pad * 2 + pw * 2 + gap);
  canvas.height = isStrip ? (top + 4 * ph + 3 * gap + 72) : (top + (ph + bubH) * 2 + gap + 72);

  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = ink;
  ctx.font = `bold 38px ${fontFamily}`;
  ctx.fillText(`《${comic.title}》`, pad, 62);
  ctx.fillStyle = '#787064';
  ctx.font = `20px ${fontFamily}`;
  ctx.fillText(`${comic.date} · ${characterName} · ${comic.poi_name.replace(/[（(].*?[）)]/g, '').slice(0, 16)}`, pad, 98);
  ctx.strokeStyle = '#D8D0C2';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pad, 112);
  ctx.lineTo(canvas.width - pad, 112);
  ctx.stroke();

  const drawOutsideBubble = (zx: number, zy: number, zw: number, zh: number, dir: 'down' | 'left', text: string, idx: number) => {
    const clean = String(text || '').trim();
    if (!clean) return;
    ctx.font = `22px ${fontFamily}`;
    const padX = 20;
    const padY = 12;
    const maxTw = Math.max(140, zw - padX * 2 - 16);
    const lines = wrapText(ctx, clean, maxTw).slice(0, 3);
    if (!lines.length) return;
    const widths = lines.map((ln) => ctx.measureText(ln).width);
    const maxLw = Math.max(...widths);
    const lh = 30;
    const bw = Math.max(130, Math.min(zw - 12, Math.ceil(maxLw) + padX * 2));
    const bh = Math.min(zh - 10, lh * lines.length + padY * 2);
    const bx0 = dir === 'down'
      ? Math.min(zx + zw - bw - 6, zx + Math.max(8, Math.floor((zw - bw) / 2) + 18))
      : zx + 14;
    const by0 = dir === 'down'
      ? zy + Math.max(2, zh - bh - 12)
      : zy + Math.max(8, Math.floor((zh - bh) / 2));
    const bx1 = bx0 + bw;
    const by1 = by0 + bh;
    const rad = Math.min(24, Math.floor(bh / 2));
    const isThought = idx === 1 && /…|\.\.\./.test(clean);
    const isShout = idx === 2 || /[！？!?]{2}/.test(clean);
    const fill = isShout ? '#FFFBE8' : '#FFFFFF';

    let tail: Array<[number, number]> | null = null;
    if (!isThought) {
      if (dir === 'down') {
        const tx = Math.max(bx0 + 26, Math.min(bx1 - 26, bx0 + Math.floor(bw / 2) + (idx % 2 === 0 ? -28 : 28)));
        tail = [[tx - 11, by1 - 3], [tx + 11, by1 - 3], [tx - 6, by1 + 22]];
      } else {
        const ty = by0 + Math.floor(bh / 2);
        tail = [[bx0 + 3, ty - 11], [bx0 + 3, ty + 11], [bx0 - 24, ty + 4]];
      }
    }

    ctx.fillStyle = 'rgba(42,38,32,0.16)';
    ctx.beginPath();
    ctx.roundRect(bx0 + 3, by0 + 4, bw, bh, rad);
    ctx.fill();
    if (tail) {
      ctx.beginPath();
      ctx.moveTo(tail[0][0] + 3, tail[0][1] + 4);
      ctx.lineTo(tail[1][0] + 3, tail[1][1] + 4);
      ctx.lineTo(tail[2][0] + 3, tail[2][1] + 4);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = fill;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(bx0, by0, bw, bh, rad);
    ctx.fill();
    ctx.stroke();

    if (tail) {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(tail[0][0], tail[0][1]);
      ctx.lineTo(tail[1][0], tail[1][1]);
      ctx.lineTo(tail[2][0], tail[2][1]);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(tail[0][0], tail[0][1]);
      ctx.lineTo(tail[2][0], tail[2][1]);
      ctx.lineTo(tail[1][0], tail[1][1]);
      ctx.stroke();
    } else {
      const dots = dir === 'down'
        ? [[bx0 + Math.floor(bw / 2), by1 + 8, 6], [bx0 + Math.floor(bw / 2) - 8, by1 + 21, 4]]
        : [[bx0 - 8, by0 + Math.floor(bh / 2), 6], [bx0 - 22, by0 + Math.floor(bh / 2) + 6, 4]];
      for (const [cx, cy, cr] of dots) {
        ctx.fillStyle = fill;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, cr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    ctx.fillStyle = ink;
    ctx.font = `22px ${fontFamily}`;
    const ty0 = by0 + Math.max(24, Math.floor((bh - lh * lines.length) / 2) + 22);
    lines.forEach((ln, li) => {
      const lw = widths[li] ?? 0;
      ctx.fillText(ln, bx0 + Math.floor((bw - lw) / 2), ty0 + li * lh);
    });
  };

  for (let i = 0; i < 4; i += 1) {
    const px = isStrip ? pad : pad + (i % 2) * (pw + gap);
    const py = isStrip ? top + i * (ph + gap) : top + Math.floor(i / 2) * (ph + bubH + gap) + bubH;
    const panel = comic.panels[i];
    if (panel?.image_file) {
      try {
        const img = await blobToImage(await loadMediaBlob(panel.image_file));
        drawCover(ctx, img, px, py, pw, ph);
      } catch {
        ctx.fillStyle = '#EEE8DC';
        ctx.fillRect(px, py, pw, ph);
      }
    } else {
      ctx.fillStyle = '#EEE8DC';
      ctx.fillRect(px, py, pw, ph);
      ctx.fillStyle = '#8C8478';
      ctx.font = `24px ${fontFamily}`;
      ctx.fillText(`第 ${i + 1} 格待绘制…`, px + 28, py + ph / 2);
    }

    ctx.strokeStyle = ink;
    ctx.lineWidth = 4;
    ctx.strokeRect(px, py, pw, ph);

    const beatTxt = `0${i + 1} ${panel?.beat || ''}`.trim();
    if (isStrip) {
      ctx.fillStyle = sage;
      ctx.beginPath();
      ctx.roundRect(px + pw + 16, py + 8, 74, 32, 8);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `bold 20px ${fontFamily}`;
      ctx.fillText(beatTxt, px + pw + 24, py + 31);
      drawOutsideBubble(px + pw, py + 46, sideW, ph - 54, 'left', panel?.caption || '', i);
    } else {
      ctx.fillStyle = sage;
      ctx.beginPath();
      ctx.roundRect(px, py - 52, 74, 34, 8);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `bold 20px ${fontFamily}`;
      ctx.fillText(beatTxt, px + 8, py - 28);
      drawOutsideBubble(px + 84, py - bubH, pw - 84, bubH, 'down', panel?.caption || '', i);
    }
  }

  ctx.fillStyle = '#878074';
  ctx.font = `20px ${fontFamily}`;
  ctx.fillText(`${characterName}的四格回忆 · 框外零遮挡气泡 · ${isStrip ? '竖版条漫 1×4' : '经典四格 2×2'} · ${comic.backend}`, pad, canvas.height - 26);
  return canvas.toDataURL('image/png');
}

export function renderComicStudioPanel(host: ComicPanelHost): void {
  const { container, characterName, candidates, comics, weeklyQuota, runComic, loadMediaBlob } = host;
  container.textContent = '';

  const card = mk('div', 'cl-card');
  card.style.marginTop = '12px';

  const header = mk('div');
  header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap';
  header.append(mk('strong', '', '四格回忆漫画册'), mk('span', 'cl-muted', `每周漫画上限：${weeklyQuota} 篇`));
  card.append(header);

  card.append(mk('p', 'cl-muted', '从已发生的真实事件生成「起/承/转/合」四格分镜，支持单格重画（不重复扣周额度）、2×2/1×4 排版及高清 PNG 导出；默认私密收藏，仅在手动点击分享时发布。'));

  const toolbar = mk('div');
  toolbar.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0';

  const evSel = mk('select', 'cl-select');
  evSel.style.cssText = 'flex:1;min-width:180px';
  if (!candidates.length) {
    const o = mk('option', '', '暂无已发生的真实事件（请先生成今日行程）');
    o.value = '';
    evSel.append(o);
  } else {
    for (const c of candidates) {
      const o = mk('option', '', `${c.date} · ${c.title}`);
      o.value = c.event_id;
      evSel.append(o);
    }
  }

  const layoutSel = mk('select', 'cl-select');
  layoutSel.style.width = 'auto';
  for (const [v, t] of [['2x2', '2×2 经典四格'], ['1x4', '1×4 竖版条漫']]) {
    const o = mk('option', '', t); o.value = v; layoutSel.append(o);
  }

  const modeSel = mk('select', 'cl-select');
  modeSel.style.width = 'auto';
  for (const [v, t] of [['four_panel', '逐格合成（清晰中文气泡）'], ['cloud_direct', '云端直出四格（单次调用）']]) {
    const o = mk('option', '', t); o.value = v; modeSel.append(o);
  }

  const createBtn = mk('button', 'cl-btn primary', '生成四格分镜草稿');
  createBtn.type = 'button';
  createBtn.onclick = () => void runComic({
    action: 'draft', event_id: evSel.value, layout: layoutSel.value, mode: modeSel.value,
  }, '四格分镜草稿已生成');

  toolbar.append(evSel, layoutSel, modeSel, createBtn);
  card.append(toolbar);

  const listWrap = mk('div');
  listWrap.style.cssText = 'display:grid;gap:12px;margin-top:8px';
  if (!comics.length) {
    listWrap.append(mk('p', 'cl-muted', '还没有四格回忆漫画，挑选上面的真实事件画第一篇吧~'));
  }

  for (const comic of comics) {
    const item = mk('article');
    item.style.cssText = 'border:1px solid #d9d3c5;border-radius:10px;padding:10px;background:#fcfaf5;display:grid;gap:8px';

    const topRow = mk('div');
    topRow.style.cssText = 'display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px';
    topRow.append(
      mk('strong', '', `《${comic.title}》 · ${comic.date} · ${comic.mode === 'cloud_direct' ? '云端直出' : (comic.layout === '1x4' ? '1×4条漫' : '2×2四格')} · ${comic.status}`),
      mk('span', 'cl-muted', comic.shared ? `已分享(${comic.share_targets.join(',')})` : '私密收藏'),
    );
    item.append(topRow);

    const previewImg = mk('img');
    previewImg.alt = comic.title;
    previewImg.style.cssText = 'max-width:100%;max-height:380px;object-fit:contain;border-radius:8px;border:1px solid #e2dccd;background:#faf6ee';
    previewImg.hidden = true;
    const hasArt = Boolean(comic.direct_file || comic.panels.some((p) => p.image_file));
    if (hasArt) {
      void composeComicToDataUrl(comic, characterName, loadMediaBlob).then((url) => {
        previewImg.src = url;
        previewImg.hidden = false;
      }).catch(() => {});
    }
    item.append(previewImg);

    const pGrid = mk('div');
    pGrid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px';
    const capInputs: Array<{ panel_index: number; input: HTMLInputElement }> = [];
    for (const p of comic.panels) {
      const box = mk('div');
      box.style.cssText = 'border:1px solid #e5dfd2;border-radius:8px;padding:8px;background:#fff;display:grid;gap:6px';
      box.append(mk('small', '', `${p.beat} · 第${p.panel_index + 1}格 (${p.status})`));
      const inp = mk('input', 'cl-input');
      inp.maxLength = 36;
      inp.value = p.caption || '';
      inp.placeholder = '气泡台词（最多36字）';
      capInputs.push({ panel_index: p.panel_index, input: inp });
      box.append(inp);
      if (comic.mode !== 'cloud_direct') {
        const rb = mk('button', 'cl-btn', `重画第 ${p.panel_index + 1} 格`);
        rb.type = 'button';
        rb.onclick = () => void runComic({ action: 'redraw_panel', comic_id: comic.comic_id, panel_index: p.panel_index }, `第 ${p.panel_index + 1} 格重画完成`);
        box.append(rb);
      }
      if (p.error) box.append(mk('small', 'cl-muted', `失败: ${p.error}`));
      pGrid.append(box);
    }
    item.append(pGrid);

    const actBar = mk('div');
    actBar.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center';
    const layToggle = mk('select', 'cl-select');
    layToggle.style.width = 'auto';
    for (const [v, t] of [['2x2', '2×2四格'], ['1x4', '1×4竖条']]) {
      const o = mk('option', '', t); o.value = v; layToggle.append(o);
    }
    layToggle.value = comic.layout;
    if (comic.mode === 'cloud_direct') layToggle.disabled = true;

    const saveBtn = mk('button', 'cl-btn', '保存分镜/排版');
    saveBtn.type = 'button';
    saveBtn.onclick = () => void runComic({
      action: 'update', comic_id: comic.comic_id, layout: layToggle.value,
      panels: capInputs.map((c) => ({ panel_index: c.panel_index, caption: c.input.value })),
    }, '分镜与排版已保存');

    actBar.append(layToggle, saveBtn);
    if (comic.status !== 'rendered') {
      const renBtn = mk('button', 'cl-btn primary', comic.status === 'partial' ? '断点续画剩余格' : '开始绘制四格');
      renBtn.type = 'button';
      renBtn.onclick = () => void runComic({ action: 'render', comic_id: comic.comic_id, resume: true }, '四格绘制完成');
      actBar.append(renBtn);
    }
    if (hasArt) {
      const expBtn = mk('button', 'cl-btn', '导出高清 PNG');
      expBtn.type = 'button';
      expBtn.onclick = () => {
        void composeComicToDataUrl(comic, characterName, loadMediaBlob).then((url) => {
          const a = document.createElement('a');
          a.href = url;
          a.download = `${comic.comic_id}_${comic.layout}.png`;
          a.click();
        });
      };
      actBar.append(expBtn);
    }
    if (comic.status === 'rendered') {
      const shBtn = mk('button', 'cl-btn', '分享到同城动态');
      shBtn.type = 'button';
      shBtn.onclick = () => void runComic({ action: 'share', comic_id: comic.comic_id, target: 'city_feed' }, '已分享到同城动态');
      actBar.append(shBtn);
    }
    const delBtn = mk('button', 'cl-btn', '删除');
    delBtn.type = 'button';
    delBtn.onclick = () => void runComic({ action: 'delete', comic_id: comic.comic_id }, '已删除漫画');
    actBar.append(delBtn);

    item.append(actBar);
    listWrap.append(item);
  }

  card.append(listWrap);
  container.append(card);
}
