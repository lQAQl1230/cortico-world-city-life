var S={home:{label:"\u5BB6",color:"#d96b52"},metro:{label:"\u5730\u94C1",color:"#2e6fd8"},bus_stop:{label:"\u516C\u4EA4",color:"#1a948a"},park:{label:"\u516C\u56ED",color:"#3b9a57"},mall:{label:"\u5546\u5708",color:"#b45491"},food_street:{label:"\u5C0F\u5403\u8857",color:"#d97c38"},campus:{label:"\u6821\u56ED",color:"#4d8fa3"},other:{label:"\u5C55\u9986/\u5E97",color:"#64748b"}},A={cat:"\u{1F431}",whale:"\u{1F433}",star:"\u2B50"},X={mount(f){let{root:E,signal:o}=f;E.classList.add("cl-root");let n=null,H="map",C=null,b={zoom:1,x:0,y:0},x=null,h="",L=new Map;f.own({dispose(){for(let t of L.values())URL.revokeObjectURL(t);L.clear()}}),E.innerHTML=`
      <div class="cl-shell">
        <header class="cl-header">
          <div id="cl-avatar" class="cl-avatar">\u{1F431}</div>
          <div class="cl-head-meta">
            <strong id="cl-char-name">\u5C0F\u4F34</strong>
            <span id="cl-loc-text" class="cl-muted">\u51C6\u5907\u51FA\u95E8\u901B\u901B</span>
            <span id="cl-weather-pill" class="cl-pill">\u2014</span>
            <span id="cl-summary-text" class="cl-muted">\u6B63\u5728\u52A0\u8F7D\u57CE\u5E02\u6570\u636E\u2026</span>
          </div>
          <button id="cl-refresh" class="cl-btn" type="button">\u5237\u65B0</button>
        </header>

        <nav class="cl-tabs" role="tablist">
          <button class="cl-tab is-active" data-tab="map" type="button">\u5730\u56FE\u4E0E\u5730\u70B9</button>
          <button class="cl-tab" data-tab="status" type="button">\u4ECA\u65E5\u72B6\u6001\u4E0E\u660E\u65E5\u5267\u672C</button>
          <button class="cl-tab" data-tab="settings" type="button">\u5BFC\u56FE\u4E0E\u5F00\u5173</button>
          <button class="cl-tab" data-tab="owner" type="button">\u6211\u7684\u65F6\u95F4\u8868</button>
          <button class="cl-tab" data-tab="economy" type="button">\u94B1\u5305\u4E0E\u793C\u7269</button>
          <button class="cl-tab" data-tab="transports" type="button">\u4EA4\u901A\u65B9\u5F0F</button>
        </nav>

        <section id="cl-tab-map" class="cl-panel">
          <div class="cl-map-layout">
            <div class="cl-card cl-map-card">
              <div class="cl-map-top">
                <span id="cl-map-city"><strong>\u57CE\u5E02\u5730\u56FE</strong> \xB7 \u6EDA\u8F6E\u7F29\u653E / \u62D6\u62FD\u5E73\u79FB</span>
                <label class="cl-check"><input id="cl-add-toggle" type="checkbox">\uFF0B\u70B9\u56FE\u8BBE\u5730\u70B9</label>
              </div>
              <div class="cl-stage">
                <canvas id="cl-canvas"></canvas>
                <div class="cl-zoom-box">
                  <button id="cl-zoom-in" class="cl-btn" type="button">\uFF0B</button>
                  <button id="cl-zoom-out" class="cl-btn" type="button">\u2212</button>
                  <button id="cl-recenter" class="cl-btn" type="button">\u5168\u56FE</button>
                  <output id="cl-zoom-label">1.0x</output>
                </div>
                <div class="cl-legend">
                  <span>\u{1F3E0} \u5BB6</span><span>\u{1F535} \u5730\u94C1</span><span>\u{1F7E2} \u516C\u56ED</span><span>\u{1F7E3} \u5546\u5708</span><span>\u{1F7E0} \u5C0F\u5403\u8857</span>
                </div>
              </div>
            </div>
            <aside class="cl-card">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <strong>\u5730\u70B9\u5217\u8868</strong>
                <span id="cl-poi-count" class="cl-muted">0 \u4E2A</span>
              </div>
              <p class="cl-muted">\u52FE\u9009\u201C\u70B9\u56FE\u8BBE\u5730\u70B9\u201D\u540E\u8F7B\u70B9\u753B\u5E03\u53EF\u8BBE\u65B0\u70B9\uFF1B\u70B9\u51FB\u4E0B\u65B9\u5730\u70B9\u6216\u56FE\u6807\u53EF\u4FEE\u6539\u3002</p>
              <ul id="cl-poi-list" class="cl-poi-list"></ul>
            </aside>
          </div>
        </section>

        <section id="cl-tab-status" class="cl-panel" hidden>
          <div class="cl-actions">
            <button id="cl-gen-today" class="cl-btn primary" type="button">\u7ACB\u5373\u751F\u6210\u4ECA\u65E5\u5267\u672C</button>
            <button id="cl-gen-tomorrow" class="cl-btn" type="button">\u63D0\u524D\u51C6\u5907\u660E\u65E5\u5267\u672C</button>
            <label class="cl-check"><input id="cl-plan-with-images" type="checkbox">\u540C\u65F6\u8BA9 ComfyUI \u51C6\u5907\u914D\u56FE</label>
            <button id="cl-reject-toggle" class="cl-btn" type="button">\u9A73\u56DE\u5FAE\u8C03\u660E\u65E5\u5267\u672C</button>
            <span id="cl-action-msg" class="cl-muted"></span>
          </div>
          <div id="cl-reject-box" class="cl-card" style="margin-bottom:12px" hidden>
            <div class="cl-field"><label>\u5FAE\u8C03\u610F\u89C1\uFF08\u6700\u591A2\u8F6E\uFF09<input id="cl-reject-input" class="cl-input" placeholder="\u4F8B\u5982\uFF1A\u660E\u65E5\u4E0B\u5348\u60F3\u5B89\u6392\u5B89\u9759\u770B\u4E66\u6216\u53BB\u5496\u5561\u5E97"></label></div>
            <div style="display:flex;gap:8px"><button id="cl-reject-send" class="cl-btn primary" type="button">\u6309\u610F\u89C1\u91CD\u6392\u660E\u65E5</button><button id="cl-reject-cancel" class="cl-btn" type="button">\u53D6\u6D88</button></div>
          </div>
          <div class="cl-grid-2">
            <div class="cl-card">
              <strong>\u5B9E\u65F6\u5929\u6C14</strong>
              <p id="cl-weather-detail" style="margin:8px 0"></p>
              <strong>\u8FD1\u671F\u751F\u6D3B\u968F\u7B14</strong>
              <ul id="cl-mem-list" style="padding-left:18px;margin:6px 0"></ul>
            </div>
            <div class="cl-card">
              <div style="display:flex;justify-content:space-between"><strong>\u5F53\u5929\u884C\u7A0B\u5B89\u6392</strong><span id="cl-plan-date" class="cl-muted"></span></div>
              <div id="cl-timeline" class="cl-timeline"></div>
            </div>
          </div>
          <div class="cl-card" style="margin-top:12px">
            <div style="display:flex;justify-content:space-between"><strong>\u660E\u65E5\u5267\u672C\u5361\uFF08\u63D0\u524D\u4E00\u5929\u51C6\u5907\uFF09</strong><span id="cl-tm-date" class="cl-muted"></span></div>
            <div id="cl-tm-timeline" class="cl-tomorrow-grid"></div>
          </div>
          <div class="cl-card" style="margin-top:12px">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <strong>\u672C\u5468\u56DE\u987E</strong>
              <button id="cl-week-btn" class="cl-btn" type="button">\u751F\u6210\u672C\u5468\u5361\u7247</button>
            </div>
            <p class="cl-muted" id="cl-week-msg">\u6C47\u603B\u8FD9\u4E00\u5468\u53BB\u8FC7\u54EA\u3001\u82B1\u4E86\u591A\u5C11\u3001\u9047\u89C1\u8C01\u3002</p>
            <div id="cl-week-card"></div>
          </div>
        </section>

        <section id="cl-tab-settings" class="cl-panel" hidden>
          <div class="cl-grid-3">
            <div class="cl-card">
              <strong>\u514D\u622A\u56FE\u81EA\u52A8\u5BFC\u56FE</strong>
              <p class="cl-muted">\u586B\u57CE\u5E02\u540D\u6216\u5730\u6807\u5373\u53EF\u901A\u8FC7 OpenStreetMap \u6293\u56FE\uFF1B\u5982\u6709\u9AD8\u5FB7 Web Key \u4E5F\u53EF\u586B\u4E0A\u3002</p>
              <div class="cl-field"><label>\u57CE\u5E02 / \u5730\u6807<input id="cl-import-addr" class="cl-input" value="\u4E0A\u6D77\u4EBA\u6C11\u5E7F\u573A"></label></div>
              <div class="cl-field"><label>\u534A\u5F84\uFF08\u516C\u91CC\uFF09<input id="cl-import-radius" class="cl-input" type="number" min="0.5" max="20" step="0.5" value="4"></label></div>
              <div class="cl-field"><label>\u9AD8\u5FB7 Web Key\uFF08\u9009\u586B\uFF09<input id="cl-amap-key" class="cl-input" type="password" placeholder="\u7559\u7A7A\u8D70 OpenStreetMap"></label></div>
              <button id="cl-auto-import" class="cl-btn primary" type="button">\u4E00\u952E\u6293\u53D6\u751F\u6210\u5730\u56FE</button>
            </div>
            <div class="cl-card">
              <strong>\u57FA\u7840\u5F62\u8C61\u4E0E\u751F\u6D3B\u504F\u597D</strong>
              <div class="cl-field"><label>\u57CE\u5E02\u540D<input id="cl-set-city" class="cl-input"></label></div>
              <div class="cl-field"><label>\u4F19\u4F34\u79F0\u547C<input id="cl-set-name" class="cl-input"></label></div>
              <div class="cl-field"><label>Q\u7248\u5730\u56FE\u5934\u50CF<select id="cl-set-avatar" class="cl-select"><option value="cat">\u5C0F\u732B\u4F19\u4F34 \u{1F431}</option><option value="whale">\u5C0F\u9CB8\u9C7C\u4F19\u4F34 \u{1F433}</option><option value="star">\u661F\u5149\u4F19\u4F34 \u2B50</option></select></label></div>
              <label class="cl-check" style="margin-bottom:10px"><input id="cl-set-rain" type="checkbox">\u96E8\u5929\u81EA\u52A8\u628A\u5BA4\u5916\u884C\u7A0B\u6539\u5230\u5BA4\u5185</label>
              <button id="cl-save-basic" class="cl-btn primary" type="button">\u4FDD\u5B58\u57FA\u7840\u8BBE\u7F6E</button>
            </div>
            <div class="cl-card">
              <strong>ComfyUI \u914D\u56FE\u5F00\u5173\uFF08\u6309\u9700\u542F\u7528\uFF09</strong>
              <p class="cl-muted">\u6CA1\u6709\u88C5 ComfyUI \u65F6\u4FDD\u6301\u5173\u95ED\u5373\u53EF\uFF0C\u5168\u529F\u80FD\u4E0D\u53D7\u5F71\u54CD\u3002</p>
              <label class="cl-check" style="margin-bottom:8px"><input id="cl-set-comfy" type="checkbox">\u542F\u7528 ComfyUI \u573A\u666F\u914D\u56FE\u8C03\u7528</label>
              <label class="cl-check" style="margin-bottom:8px"><input id="cl-set-autofill" type="checkbox">\u5141\u8BB8\u767D\u5929\u7F3A\u56FE\u65F6\u7ACB\u523B\u8865\u753B</label>
              <div class="cl-grid-2">
                <div class="cl-field"><label>\u7A97\u53E3\u5F00\u59CB<input id="cl-set-wstart" class="cl-input" type="time" value="07:00"></label></div>
                <div class="cl-field"><label>\u7A97\u53E3\u7ED3\u675F<input id="cl-set-wend" class="cl-input" type="time" value="22:00"></label></div>
              </div>
              <div class="cl-field"><label>ComfyUI \u5730\u5740<input id="cl-set-comfyurl" class="cl-input" value="http://127.0.0.1:8188"></label></div>
              <div class="cl-field"><label>\u5927\u6A21\u578B\u6587\u4EF6\u540D\uFF08\u7559\u7A7A\u81EA\u52A8\u8BC6\u522B\uFF09<input id="cl-set-ckpt" class="cl-input" placeholder="\u7559\u7A7A\u81EA\u52A8\u8BFB\u53D6 ComfyUI \u7B2C\u4E00\u4E2A\u6A21\u578B"></label></div>
              <button id="cl-save-comfy" class="cl-btn primary" type="button">\u4FDD\u5B58 ComfyUI \u8BBE\u7F6E</button>
            </div>
          </div>
        </section>

        <section id="cl-tab-owner" class="cl-panel" hidden>
          <div class="cl-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
              <strong>\u6211\u7684\u4F5C\u606F\u65F6\u95F4\u8868</strong>
              <select id="cl-sched-kind" class="cl-select" style="width:auto"><option value="weekday">\u5DE5\u4F5C\u65E5</option><option value="weekend">\u5468\u672B</option><option value="today">\u4ECA\u65E5\u4E34\u65F6</option></select>
            </div>
            <div id="cl-sched-rows"></div>
            <div style="display:flex;gap:8px;margin-top:8px"><button id="cl-sched-add" class="cl-btn" type="button">\uFF0B\u6DFB\u52A0\u65F6\u6BB5</button><button id="cl-sched-save" class="cl-btn primary" type="button">\u4FDD\u5B58\u65F6\u95F4\u8868</button></div>
          </div>
        </section>

        <section id="cl-tab-economy" class="cl-panel" hidden>
          <div class="cl-grid-2">
            <div class="cl-card">
              <strong>\u4F19\u4F34\u94B1\u5305</strong>
              <p style="font-size:24px;font-weight:700;margin:8px 0" id="cl-balance">\xA50.00</p>
              <div class="cl-field"><label>\u6BCF\u65E5\u96F6\u82B1\u94B1\uFF08\u5143\uFF09<input id="cl-daily-allow" class="cl-input" type="number" min="0" step="1"></label></div>
              <button id="cl-save-allow" class="cl-btn" type="button">\u4FDD\u5B58\u6BCF\u65E5\u989D\u5EA6</button>
              <div class="cl-field" style="margin-top:10px"><label>\u4E34\u65F6\u53D1\u4E00\u7B14\uFF08\u5143\uFF09<input id="cl-grant-amt" class="cl-input" type="number" min="1" step="1" value="20"></label></div>
              <button id="cl-grant-btn" class="cl-btn primary" type="button">\u53D1\u653E\u96F6\u82B1\u94B1</button>
              <ul id="cl-tx-list" style="padding-left:18px;margin-top:10px"></ul>
            </div>
            <div class="cl-card">
              <strong>\u793C\u7269\u80CC\u5305</strong>
              <div id="cl-gift-list" style="display:flex;flex-direction:column;gap:8px;margin-top:8px"></div>
            </div>
          </div>
        </section>

        <section id="cl-tab-transports" class="cl-panel" hidden>
          <div class="cl-card">
            <strong>\u51FA\u884C\u4EA4\u901A\u5DE5\u5177</strong>
            <p class="cl-muted">\u89C4\u5212\u51FA\u884C\u8DEF\u7EBF\u65F6\u4F1A\u6839\u636E\u8DDD\u79BB\u3001\u8D39\u7528\u548C\u96E8\u5929\u6761\u4EF6\u81EA\u52A8\u9009\u62E9\u3002</p>
            <div id="cl-tr-rows" style="margin-top:8px"></div>
            <div style="display:flex;gap:8px;margin-top:8px"><button id="cl-tr-add" class="cl-btn" type="button">\uFF0B\u6DFB\u52A0\u4EA4\u901A\u5DE5\u5177</button><button id="cl-tr-save" class="cl-btn primary" type="button">\u4FDD\u5B58\u4EA4\u901A\u65B9\u5F0F</button></div>
          </div>
        </section>
      </div>

      <div id="cl-poi-modal" class="cl-modal-backdrop" hidden>
        <div class="cl-modal">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
            <strong id="cl-poi-modal-title">\u7F16\u8F91\u5730\u70B9</strong>
            <button id="cl-poi-close" class="cl-btn" type="button">\xD7</button>
          </div>
          <input id="cl-poi-id" type="hidden"><input id="cl-poi-x" type="hidden"><input id="cl-poi-y" type="hidden">
          <div class="cl-field"><label>\u5730\u70B9\u540D\u79F0<input id="cl-poi-name" class="cl-input" required></label></div>
          <div class="cl-field"><label>\u7C7B\u578B<select id="cl-poi-cat" class="cl-select"><option value="home">\u5BB6</option><option value="metro">\u5730\u94C1\u7AD9</option><option value="bus_stop">\u516C\u4EA4\u7AD9</option><option value="park">\u516C\u56ED</option><option value="mall">\u5546\u5708</option><option value="food_street">\u5C0F\u5403\u8857</option><option value="campus">\u6821\u56ED</option><option value="other">\u5C55\u9986\u6216\u5C0F\u5E97</option></select></label></div>
          <div class="cl-field"><label>\u670D\u52A1\u6807\u7B7E\uFF08\u9017\u53F7\u5206\u9694\uFF09<input id="cl-poi-srv" class="cl-input" placeholder="\u5496\u5561, \u770B\u4E66, \u6563\u6B65"></label></div>
          <div class="cl-field"><label>\u53EF\u4E70\u793C\u7269\u793A\u4F8B\uFF08\u9017\u53F7\u5206\u9694\uFF09<input id="cl-poi-gifts" class="cl-input" placeholder="\u4E66\u7B7E, \u660E\u4FE1\u7247"></label></div>
          <div style="display:flex;gap:12px;margin:8px 0">
            <label class="cl-check"><input id="cl-poi-indoor" type="checkbox">\u5BA4\u5185</label>
            <label class="cl-check"><input id="cl-poi-home" type="checkbox">\u8BBE\u4E3A\u5C0F\u7A9D</label>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px">
            <button id="cl-poi-del" class="cl-btn danger" type="button" hidden>\u5220\u9664</button>
            <button id="cl-poi-save" class="cl-btn primary" type="button">\u4FDD\u5B58\u5730\u70B9</button>
          </div>
        </div>
      </div>

      <div id="cl-photo-modal" class="cl-modal-backdrop" hidden>
        <div class="cl-modal">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
            <strong id="cl-photo-title">\u73B0\u573A\u751F\u6D3B\u7167</strong>
            <button id="cl-photo-close" class="cl-btn" type="button">\xD7</button>
          </div>
          <img id="cl-photo-img" alt="\u573A\u666F\u914D\u56FE">
          <p id="cl-photo-meta" class="cl-muted"></p>
        </div>
      </div>
    `;let e=t=>E.querySelector(t),v=e("#cl-canvas"),i=v.getContext("2d");function T(){let t=v.clientWidth||640,l=v.clientHeight||420,a=Math.max(.1,Math.min((t-60)/1e3,(l-60)/1e3))*b.zoom,d=(t-1e3*a)/2+b.x,r=(l-1e3*a)/2+b.y;return{s:a,x:d,y:r,toScreen:(m,p)=>({sx:d+m*a,sy:r+p*a})}}function j(){let t=v.parentElement;if(!t)return;let l=Math.min(2,window.devicePixelRatio||1),c=t.clientWidth||640,a=t.clientHeight||420;v.width=Math.round(c*l),v.height=Math.round(a*l),i.setTransform(l,0,0,l,0,0),w()}function w(){let t=v.clientWidth||640,l=v.clientHeight||420;i.clearRect(0,0,t,l),i.fillStyle="#f2f4f7",i.fillRect(0,0,t,l);let c=T();i.fillStyle="#a8d7f5",i.beginPath();let a=c.toScreen(790,0),d=c.toScreen(860,0),r=c.toScreen(885,1e3),m=c.toScreen(805,1e3);i.moveTo(a.sx,a.sy),i.lineTo(d.sx,d.sy),i.lineTo(r.sx,r.sy),i.lineTo(m.sx,m.sy),i.closePath(),i.fill();for(let s of n?.city_map.pois??[]){if(s.category!=="park")continue;let g=c.toScreen(s.norm_x,s.norm_y);i.fillStyle="#ccead1",i.beginPath(),i.ellipse(g.sx,g.sy,46*Math.sqrt(b.zoom),32*Math.sqrt(b.zoom),0,0,Math.PI*2),i.fill()}i.strokeStyle="#ffffff",i.lineWidth=Math.max(3,4.5*Math.sqrt(b.zoom));for(let s of[[140,260,920,260],[100,480,940,480],[140,690,910,690],[320,80,320,920],[560,80,560,920]]){let g=c.toScreen(s[0],s[1]),_=c.toScreen(s[2],s[3]);i.beginPath(),i.moveTo(g.sx,g.sy),i.lineTo(_.sx,_.sy),i.stroke()}i.strokeStyle="#f7ca74",i.lineWidth=Math.max(5,7*Math.sqrt(b.zoom));for(let s of[[80,355,950,345],[80,585,950,580],[440,60,445,940],[670,60,665,940]]){let g=c.toScreen(s[0],s[1]),_=c.toScreen(s[2],s[3]);i.beginPath(),i.moveTo(g.sx,g.sy),i.lineTo(_.sx,_.sy),i.stroke()}let p=n?.city_map.pois??[],u=p.find(s=>s.poi_id===n?.active_block?.poi_id)??n?.home_poi??p[0];if(n?.home_poi&&u&&u.poi_id!==n.home_poi.poi_id){let s=c.toScreen(n.home_poi.norm_x,n.home_poi.norm_y),g=c.toScreen(u.norm_x,u.norm_y);i.save(),i.setLineDash([6,5]),i.strokeStyle="#3b82f6",i.lineWidth=2.2,i.beginPath(),i.moveTo(s.sx,s.sy),i.lineTo(g.sx,g.sy),i.stroke(),i.restore()}let k=b.zoom>=1.2;i.font="11px system-ui, sans-serif";for(let s of p){if(!k&&(s.category==="bus_stop"||s.category==="metro"))continue;let g=c.toScreen(s.norm_x,s.norm_y),_=S[s.category]??S.other;i.fillStyle=_.color,i.beginPath(),i.arc(g.sx,g.sy,s.poi_id===C?9:6.5,0,Math.PI*2),i.fill(),i.strokeStyle="#fff",i.lineWidth=2,i.stroke();let U=s.category==="home"?`\u{1F3E0} ${s.name}`:s.name,Y=i.measureText(U).width;i.fillStyle="rgba(255,255,255,0.88)",i.fillRect(g.sx+9,g.sy-9,Y+8,17),i.fillStyle="#24332a",i.fillText(U,g.sx+13,g.sy+3)}if(u&&n){let s=c.toScreen(u.norm_x,u.norm_y);i.fillStyle="#fff",i.beginPath(),i.arc(s.sx,s.sy-14,15,0,Math.PI*2),i.fill(),i.strokeStyle="#d96b52",i.lineWidth=2,i.stroke(),i.font="17px system-ui, sans-serif",i.textAlign="center",i.fillText(A[n.settings.petAvatar]??"\u{1F431}",s.sx,s.sy-8),i.textAlign="left"}e("#cl-zoom-label").textContent=`${b.zoom.toFixed(1)}x`}async function N(t,l){if(L.has(t)){l.src=L.get(t);return}try{let c=await f.invokeBinary("media",[t]),a=URL.createObjectURL(c);L.set(t,a),l.src=a}catch{l.alt="\u914D\u56FE\u6682\u4E0D\u53EF\u7528"}}function B(t){if(t.status==="cancelled")return"cancelled";let l=new Date(t.start_at).getTime(),c=new Date(t.end_at).getTime();if(!Number.isFinite(l)||!Number.isFinite(c))return t.status||"planned";let a=Date.now();return a>=c?"completed":a>=l?"active":t.status==="modified"?"modified":"planned"}function P(t,l,c){if(t.replaceChildren(),!l.length){t.append(Object.assign(document.createElement("p"),{className:"cl-muted",textContent:c}));return}for(let a of l){let d=document.createElement("div");d.className=`cl-row ${B(a)}`;let r=document.createElement("div");if(r.style.flex="1",r.innerHTML=`<div><strong>${a.start_at.slice(11,16)}\u2013${a.end_at.slice(11,16)}</strong> \xB7 ${f.ui.esc(a.poi_name)}</div><div class="cl-muted">${f.ui.esc(a.activity)}</div>`,d.append(r),a.image_file){let m=document.createElement("button");m.type="button",m.className="cl-thumb";let p=document.createElement("img");m.append(p),N(a.image_file,p),m.addEventListener("click",()=>{e("#cl-photo-title").textContent=a.poi_name,e("#cl-photo-meta").textContent=`${a.start_at.slice(11,16)}\u2013${a.end_at.slice(11,16)} \xB7 ${a.activity}`,N(a.image_file,e("#cl-photo-img")),e("#cl-photo-modal").hidden=!1},{signal:o}),d.append(m)}t.append(d)}}function O(){if(!n)return;e("#cl-avatar").textContent=A[n.settings.petAvatar]??"\u{1F431}",e("#cl-char-name").textContent=n.settings.characterName||"\u5C0F\u4F34",e("#cl-loc-text").textContent=n.active_block?`${n.active_block.poi_name}`:"\u51C6\u5907\u51FA\u53D1",e("#cl-weather-pill").textContent=`${n.weather.temp_c}\xB0C \xB7 ${n.weather.condition}`,e("#cl-summary-text").textContent=n.active_block?.activity||n.updates[0]||"",e("#cl-map-city").innerHTML=`<strong>${f.ui.esc(n.city_map.city_name)}</strong> \xB7 \u5171 ${n.city_map.pois.length} \u4E2A\u5730\u70B9`,e("#cl-poi-count").textContent=`${n.city_map.pois.length} \u4E2A`;let t=e("#cl-poi-list");t.replaceChildren();for(let c of n.city_map.pois){let a=document.createElement("li");a.className=`cl-poi-item${c.poi_id===C?" is-selected":""}`;let d=S[c.category]??S.other,r=document.createElement("div");r.innerHTML=`<strong>${f.ui.esc(c.name)}</strong><div class="cl-muted">${d.label} \xB7 ${c.is_indoor?"\u5BA4\u5185":"\u5BA4\u5916"}</div>`;let m=Object.assign(document.createElement("button"),{type:"button",className:"cl-btn",textContent:"\u7F16\u8F91"});m.addEventListener("click",()=>$(c),{signal:o}),a.append(r,m),t.append(a)}e("#cl-weather-detail").textContent=`${n.weather.city}\uFF1A${n.weather.condition}\uFF0C\u5F53\u524D ${n.weather.temp_c}\xB0C\uFF08${n.weather.temp_min_c}~${n.weather.temp_max_c}\xB0C\uFF09`;let l=e("#cl-mem-list");l.replaceChildren();for(let c of n.memories.slice(0,8))l.append(Object.assign(document.createElement("li"),{textContent:`[${c.category}] ${c.summary}`}));e("#cl-plan-date").textContent=n.plan?.date||n.date,P(e("#cl-timeline"),n.plan?.blocks??[],"\u4ECA\u5929\u8FD8\u6CA1\u751F\u6210\u5267\u672C\uFF0C\u70B9\u51FB\u4E0A\u65B9\u751F\u6210\u6309\u94AE\u5373\u53EF\u3002"),e("#cl-tm-date").textContent=n.tomorrow_plan?`${n.tomorrow_plan.date} \xB7 \u5DF2\u51C6\u5907 ${n.tomorrow_plan.blocks.length} \u6BB5`:`${n.tomorrow_date} \xB7 \u5C1A\u672A\u63D0\u524D\u51C6\u5907`,P(e("#cl-tm-timeline"),n.tomorrow_plan?.blocks??[],"\u53EF\u968F\u65F6\u70B9\u4E0A\u65B9\u300C\u63D0\u524D\u51C6\u5907\u660E\u65E5\u5267\u672C\u300D\u9884\u5148\u89C4\u5212\u660E\u5929\u3002"),e("#cl-plan-with-images").checked=!!n.settings.prepareImagesWithPlan,e("#cl-set-city").value=n.settings.cityName,e("#cl-set-name").value=n.settings.characterName,e("#cl-set-avatar").value=n.settings.petAvatar,e("#cl-set-rain").checked=n.settings.rainToIndoor,e("#cl-set-comfy").checked=n.settings.enableComfy,e("#cl-set-autofill").checked=n.settings.autoFillImages,e("#cl-set-wstart").value=n.settings.imageWindowStart,e("#cl-set-wend").value=n.settings.imageWindowEnd,e("#cl-set-comfyurl").value=n.settings.comfyUrl,e("#cl-set-ckpt").value=n.settings.checkpointName,h&&(e("#cl-action-msg").textContent=h),I(),R(),z(),w()}function $(t,l=500,c=500){e("#cl-poi-modal-title").textContent=t?"\u4FEE\u6539\u5730\u70B9":"\u65B0\u589E\u57CE\u5E02\u5730\u70B9",e("#cl-poi-id").value=t?.poi_id||"",e("#cl-poi-x").value=String(Math.round(t?.norm_x??l)),e("#cl-poi-y").value=String(Math.round(t?.norm_y??c)),e("#cl-poi-name").value=t?.name||"",e("#cl-poi-cat").value=t?.category||"other",e("#cl-poi-srv").value=(t?.services??[]).join(", "),e("#cl-poi-gifts").value=(t?.gift_candidates??[]).join(", "),e("#cl-poi-indoor").checked=t?.is_indoor??!0,e("#cl-poi-home").checked=t?.poi_id===n?.city_map.home_poi_id,e("#cl-poi-del").hidden=!t||t.poi_id===n?.city_map.home_poi_id,e("#cl-poi-modal").hidden=!1}function I(){if(!n)return;let t=e("#cl-sched-kind").value,l=n.owner_schedule[t]??[],c=e("#cl-sched-rows");c.replaceChildren(),l.forEach((a,d)=>{let r=document.createElement("div");r.className="cl-edit-row";let m=Object.assign(document.createElement("input"),{className:"cl-input",value:a.start,placeholder:"09:00"}),p=Object.assign(document.createElement("input"),{className:"cl-input",value:a.end,placeholder:"18:00"}),u=document.createElement("select");u.className="cl-select",u.innerHTML='<option value="work">\u5DE5\u4F5C\u5B66\u4E60</option><option value="free">\u7A7A\u95F2\u966A\u4F34</option><option value="rest">\u7761\u89C9\u4F11\u606F</option>',u.value=a.status;let k=Object.assign(document.createElement("button"),{type:"button",className:"cl-btn danger",textContent:"\u5220\u9664"});m.addEventListener("change",()=>{a.start=m.value},{signal:o}),p.addEventListener("change",()=>{a.end=p.value},{signal:o}),u.addEventListener("change",()=>{a.status=u.value},{signal:o}),k.addEventListener("click",()=>{l.splice(d,1),I()},{signal:o}),r.append(m,p,u,k),c.append(r)})}function R(){if(!n)return;e("#cl-balance").textContent=`\xA5${n.wallet.balance.toFixed(2)}`,e("#cl-daily-allow").value=String(n.wallet.daily_allowance);let t=e("#cl-tx-list");t.replaceChildren();for(let c of n.wallet.transactions.slice(0,10))t.append(Object.assign(document.createElement("li"),{textContent:`${c.at} \xB7 ${c.note} \xB7 ${c.amount>=0?"+":""}\xA5${c.amount}`}));let l=e("#cl-gift-list");l.replaceChildren();for(let c of n.wallet.gifts){let a=document.createElement("div");a.className="cl-row",a.append(Object.assign(document.createElement("span"),{textContent:c.name,style:"flex:1"}));let d=Object.assign(document.createElement("button"),{type:"button",className:"cl-btn",textContent:c.delivered?"\u5DF2\u9001\u51FA":"\u6807\u8BB0\u9001\u51FA",disabled:c.delivered});d.addEventListener("click",()=>{y("deliverGift",[{gift_id:c.gift_id}],"\u793C\u7269\u5DF2\u6807\u8BB0\u9001\u51FA")},{signal:o}),a.append(d),l.append(a)}}function z(){if(!n)return;let t=e("#cl-tr-rows");t.replaceChildren(),n.transports.forEach((l,c)=>{let a=document.createElement("div");a.className="cl-edit-row";let d=Object.assign(document.createElement("input"),{type:"checkbox",checked:l.enabled}),r=Object.assign(document.createElement("input"),{className:"cl-input",value:l.name}),m=Object.assign(document.createElement("input"),{className:"cl-input",type:"number",value:String(l.speed_kmh)}),p=Object.assign(document.createElement("input"),{className:"cl-input",type:"number",value:String(l.cost)}),u=Object.assign(document.createElement("input"),{type:"checkbox",checked:l.rain_available}),k=Object.assign(document.createElement("button"),{type:"button",className:"cl-btn danger",textContent:"\u5220"});d.addEventListener("change",()=>{l.enabled=d.checked},{signal:o}),r.addEventListener("change",()=>{l.name=r.value},{signal:o}),m.addEventListener("change",()=>{l.speed_kmh=Number(m.value)},{signal:o}),p.addEventListener("change",()=>{l.cost=Number(p.value)},{signal:o}),u.addEventListener("change",()=>{l.rain_available=u.checked},{signal:o}),k.addEventListener("click",()=>{n.transports.splice(c,1),z()},{signal:o});let s=document.createElement("label");s.className="cl-check",s.append(u,"\u96E8\u5929\u53EF\u7528");let g=document.createElement("label");g.className="cl-check",g.append(d,r),a.append(g,m,p,s,k),t.append(a)})}async function M(){n=await f.invoke("state"),O()}async function y(t,l,c){h="\u5904\u7406\u4E2D\u2026",e("#cl-action-msg").textContent=h;try{let a=await f.invoke(t,l);a?.state?n=a.state:await M();let d=typeof a?.rendered_images=="number"&&a.rendered_images>0?`\uFF08\u5DF2\u751F\u6210 ${a.rendered_images} \u5F20\u914D\u56FE\uFF09`:"";h=`${a?.message||c}${d}`,O(),f.refresh()}catch(a){h=a instanceof Error?a.message:String(a),e("#cl-action-msg").textContent=h,f.ui.toast(h)}}E.querySelectorAll(".cl-tab").forEach(t=>{t.addEventListener("click",()=>{H=t.dataset.tab||"map",E.querySelectorAll(".cl-tab").forEach(l=>l.classList.toggle("is-active",l===t));for(let l of["map","status","settings","owner","economy","transports"])e(`#cl-tab-${l}`).hidden=l!==H;H==="map"&&j()},{signal:o})}),v.addEventListener("wheel",t=>{t.preventDefault();let l=v.getBoundingClientRect(),c=t.clientX-l.left,a=t.clientY-l.top,d=T(),r=(c-d.x)/d.s,m=(a-d.y)/d.s;b.zoom=Math.max(.65,Math.min(4.5,b.zoom*(t.deltaY<0?1.15:.87)));let p=T();b.x+=c-(p.x+r*p.s),b.y+=a-(p.y+m*p.s),w()},{passive:!1,signal:o}),v.addEventListener("pointerdown",t=>{v.setPointerCapture(t.pointerId),x={id:t.pointerId,startX:t.clientX,startY:t.clientY,panX:b.x,panY:b.y,moved:!1}},{signal:o}),v.addEventListener("pointermove",t=>{if(!x||x.id!==t.pointerId)return;let l=t.clientX-x.startX,c=t.clientY-x.startY;Math.hypot(l,c)>5&&(x.moved=!0),x.moved&&(b.x=x.panX+l,b.y=x.panY+c,w())},{signal:o}),v.addEventListener("pointerup",t=>{if(!x||x.id!==t.pointerId)return;let l=x.moved;if(x=null,l)return;let c=v.getBoundingClientRect(),a=t.clientX-c.left,d=t.clientY-c.top,r=T(),m=(n?.city_map.pois??[]).find(p=>{let u=r.toScreen(p.norm_x,p.norm_y);return Math.hypot(u.sx-a,u.sy-d)<=14});if(m)C=m.poi_id,$(m),w();else if(e("#cl-add-toggle").checked){let p=(a-r.x)/r.s,u=(d-r.y)/r.s;p>=0&&p<=1e3&&u>=0&&u<=1e3&&$(null,p,u)}},{signal:o}),e("#cl-refresh").addEventListener("click",()=>{M()},{signal:o}),e("#cl-zoom-in").addEventListener("click",()=>{b.zoom=Math.min(4.5,b.zoom*1.25),w()},{signal:o}),e("#cl-zoom-out").addEventListener("click",()=>{b.zoom=Math.max(.65,b.zoom*.8),w()},{signal:o}),e("#cl-recenter").addEventListener("click",()=>{b={zoom:1,x:0,y:0},w()},{signal:o}),e("#cl-gen-today").addEventListener("click",()=>{let t=e("#cl-plan-with-images").checked;y("generatePlan",[{with_images:t}],"\u4ECA\u65E5\u57CE\u5E02\u5267\u672C\u5DF2\u66F4\u65B0")},{signal:o}),e("#cl-gen-tomorrow").addEventListener("click",()=>{if(!n)return;let t=e("#cl-plan-with-images").checked;y("generatePlan",[{date:n.tomorrow_date,with_images:t}],"\u660E\u65E5\u5267\u672C\u5361\u5DF2\u63D0\u524D\u51C6\u5907\u597D")},{signal:o}),e("#cl-plan-with-images").addEventListener("change",t=>{y("saveSettings",[{prepareImagesWithPlan:t.target.checked}],"\u504F\u597D\u5DF2\u66F4\u65B0")},{signal:o}),e("#cl-week-btn").addEventListener("click",()=>{let t=e("#cl-week-btn");t.disabled=!0,e("#cl-week-msg").textContent="\u6B63\u5728\u6574\u7406\u8FD9\u5468\u7684\u751F\u6D3B\u2026",f.invoke("weekSummary",[]).then(l=>{e("#cl-week-card").innerHTML=l?.summary?.card_html||"",e("#cl-week-msg").textContent=l?.summary?`\u53BB\u8FC7 ${l.summary.stats.places} \u4E2A\u5730\u65B9 \xB7 \u82B1\u4E86 \xA5${l.summary.stats.spend}`:"\u8FD9\u5468\u8FD8\u6CA1\u6709\u8BB0\u5F55\u3002"}).catch(l=>{e("#cl-week-msg").textContent=l instanceof Error?l.message:String(l)}).finally(()=>{t.disabled=!1})},{signal:o}),e("#cl-reject-toggle").addEventListener("click",()=>{e("#cl-reject-box").hidden=!1},{signal:o}),e("#cl-reject-cancel").addEventListener("click",()=>{e("#cl-reject-box").hidden=!0},{signal:o}),e("#cl-reject-send").addEventListener("click",()=>{e("#cl-reject-box").hidden=!0,y("rejectPlan",[{feedback:e("#cl-reject-input").value}],"\u5DF2\u91CD\u6392\u660E\u65E5\u5267\u672C")},{signal:o}),e("#cl-auto-import").addEventListener("click",()=>{y("autoImport",[{address:e("#cl-import-addr").value,radius_km:Number(e("#cl-import-radius").value),amap_web_key:e("#cl-amap-key").value}],"\u5730\u56FE\u6293\u56FE\u5165\u5E93\u6210\u529F")},{signal:o}),e("#cl-save-basic").addEventListener("click",()=>{y("saveSettings",[{cityName:e("#cl-set-city").value,characterName:e("#cl-set-name").value,petAvatar:e("#cl-set-avatar").value,rainToIndoor:e("#cl-set-rain").checked}],"\u57FA\u7840\u5F62\u8C61\u8BBE\u7F6E\u5DF2\u4FDD\u5B58")},{signal:o}),e("#cl-save-comfy").addEventListener("click",()=>{y("saveSettings",[{enableComfy:e("#cl-set-comfy").checked,autoFillImages:e("#cl-set-autofill").checked,imageWindowStart:e("#cl-set-wstart").value,imageWindowEnd:e("#cl-set-wend").value,comfyUrl:e("#cl-set-comfyurl").value,checkpointName:e("#cl-set-ckpt").value}],"ComfyUI \u8BBE\u7F6E\u5DF2\u4FDD\u5B58")},{signal:o}),e("#cl-sched-kind").addEventListener("change",I,{signal:o}),e("#cl-sched-add").addEventListener("click",()=>{if(!n)return;let t=e("#cl-sched-kind").value;n.owner_schedule[t].push({start:"19:00",end:"22:00",status:"free",poi_id:""}),I()},{signal:o}),e("#cl-sched-save").addEventListener("click",()=>{n&&y("saveOwnerSchedule",[{owner_schedule:n.owner_schedule}],"\u65F6\u95F4\u8868\u5DF2\u4FDD\u5B58")},{signal:o}),e("#cl-save-allow").addEventListener("click",()=>{y("updateEconomy",[{daily_allowance:Number(e("#cl-daily-allow").value)}],"\u6BCF\u65E5\u989D\u5EA6\u5DF2\u4FDD\u5B58")},{signal:o}),e("#cl-grant-btn").addEventListener("click",()=>{y("updateEconomy",[{amount:Number(e("#cl-grant-amt").value)}],"\u96F6\u82B1\u94B1\u5DF2\u53D1\u653E")},{signal:o}),e("#cl-tr-add").addEventListener("click",()=>{n&&(n.transports.push({id:`mode-${Date.now().toString(36)}`,name:"\u5C0F\u7535\u9A74",enabled:!0,speed_kmh:22,max_walk_km:8,cost:1,rain_available:!1}),z())},{signal:o}),e("#cl-tr-save").addEventListener("click",()=>{n&&y("saveTransports",[{transports:n.transports}],"\u4EA4\u901A\u65B9\u5F0F\u5DF2\u4FDD\u5B58")},{signal:o}),e("#cl-poi-close").addEventListener("click",()=>{e("#cl-poi-modal").hidden=!0},{signal:o}),e("#cl-photo-close").addEventListener("click",()=>{e("#cl-photo-modal").hidden=!0},{signal:o}),e("#cl-poi-save").addEventListener("click",()=>{e("#cl-poi-modal").hidden=!0,y("upsertPoi",[{poi:{poi_id:e("#cl-poi-id").value||void 0,name:e("#cl-poi-name").value,category:e("#cl-poi-cat").value,norm_x:Number(e("#cl-poi-x").value),norm_y:Number(e("#cl-poi-y").value),services:e("#cl-poi-srv").value.split(/[,，]/).map(t=>t.trim()).filter(Boolean),gift_candidates:e("#cl-poi-gifts").value.split(/[,，]/).map(t=>t.trim()).filter(Boolean),is_indoor:e("#cl-poi-indoor").checked},set_home:e("#cl-poi-home").checked}],"\u5730\u70B9\u5DF2\u4FDD\u5B58")},{signal:o}),e("#cl-poi-del").addEventListener("click",()=>{e("#cl-poi-modal").hidden=!0,y("deletePoi",[{poi_id:e("#cl-poi-id").value}],"\u5730\u70B9\u5DF2\u5220\u9664")},{signal:o});let W=new ResizeObserver(j);W.observe(E),f.own({dispose:()=>W.disconnect()}),j(),M(),f.interval(()=>{M()},2e4),document.addEventListener("visibilitychange",()=>{document.visibilityState==="visible"&&M()},{signal:o})}},q={panels:{console:X}},G=q;export{G as default};
//# sourceMappingURL=webui.js.map
