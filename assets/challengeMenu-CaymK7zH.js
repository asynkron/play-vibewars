import{t as e}from"./hudIcons-CWcUbrPM.js";import{A as t,K as n,P as r,j as i,q as a}from"./index-zpo9oh2F.js";import{i as o,n as s,r as c}from"./challenge-DKE0KXe5.js";function l(l,u){let d=o(),f=[{key:`daily`,title:`Daily Island`,type:`Daily`,link:a(c(d)),description:`Everyone starts with the same island, roads and forces. A new island appears at midnight UTC.`,objective:`Win against the medium AI in as few rounds as possible.`,completed:!1},{key:`arcade`,title:`Arcade`,type:`3 battles`,link:a(s()),description:`Start at Three Crossings. Win to advance to a new battlefield with a fresh force and a stronger opponent.`,objective:`Win all three battles in a row. A loss ends the run.`,completed:!1},...r.map(e=>({key:e.key,title:e.title,type:`1 turn`,link:t(e.key),description:e.message,objective:e.objective,completed:!!i(e.key)}))],p=n(`
        <header class="setup-heading"><h2>Challenges</h2>
            <nav><a href="./">Campaign</a><a href="?screen=skirmish">Skirmish</a></nav>
        </header>
        <nav class="challenge-tools">
            <a href="?screen=workshop">${e(`map`)} Workshop</a>
            <a href="?screen=iron">${e(`medal`)} Iron Line</a>
        </nav>
        <div class="line-stops" role="group" aria-label="Choose challenge"></div>
        <div class="line-dispatch" aria-live="polite"></div>
        <a class="line-deploy">Start challenge ${e(`next`)}</a>`),m=p.querySelector(`.line-stops`),h=p.querySelector(`.line-dispatch`),g=p.querySelector(`.line-deploy`);function _(t){let n=new URL(t.link,location.href);l.prepare(n.searchParams.get(`map`));for(let e of m.querySelectorAll(`button`))e.setAttribute(`aria-pressed`,String(e.dataset.challenge===t.key));let r=t.key===`daily`?d+` UTC`:t.key===`arcade`?`Arcade run`:`One-turn puzzle`;h.innerHTML=`<header class="rail-label"><span>${r}</span></header>
            <p>${t.description}</p>
            <div class="dispatch-target">${e(`attack`)} <strong>${t.objective}</strong></div>`,g.href=n.href}f.forEach((t,n)=>{let r=document.createElement(`button`);r.type=`button`,r.dataset.challenge=t.key,r.innerHTML=`<span>${t.completed?e(`check`):`0`+(n+1)}</span>
            <b>${t.title}</b><small>${t.type}</small>`,r.onclick=()=>_(t),m.append(r)}),g.onclick=e=>{e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||(e.preventDefault(),l.deploy(new URL(g.href)))},_(f.find(e=>e.key===u)??f[0]),document.title=`Challenges · VibeWars`,document.body.appendChild(p)}export{l as showChallenges};