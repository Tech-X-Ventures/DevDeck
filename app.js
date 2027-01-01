(function(){
  "use strict";

  /* ---------- Launch checklist (same for every product) ---------- */
  var CHECK_ITEMS = [
    {id:"landing",  t:"Landing page live",        s:"Product page on the web"},
    {id:"download", t:"Direct download button",   s:"Always points to the newest APK"},
    {id:"privacy",  t:"Privacy page",             s:"Linked from the product site"},
    {id:"onboard",  t:"Onboarding checklist",     s:"First-run guide for new users"},
    {id:"og",       t:"Link preview image",       s:"Proper preview when the link is shared"},
    {id:"sitemap",  t:"Sitemap",                  s:"Search engines can find every page"},
    {id:"favicon",  t:"Favicon",                  s:"Product icon in the browser tab"},
    {id:"phonetest",t:"Real-phone test",          s:"Download and install checked on a phone"}
  ];

  /* Flat muted tones + simple line icons for card headers (no photos, no emoji) */
  var TONES = [
    {bg:"#e8eef7", fg:"#3d5a80", soft:"#c9d8ec"},
    {bg:"#e3f0ee", fg:"#1f6f63", soft:"#bfe0da"},
    {bg:"#eaf2e4", fg:"#4a7c3a", soft:"#cfe3c2"},
    {bg:"#ececf1", fg:"#3c3c4d", soft:"#cfcfdd"},
    {bg:"#f7ece4", fg:"#96603a", soft:"#ecd3bd"}
  ];
  var ICONS = {
    book:'<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 0 4 5.5v14Z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
    wallet:'<path d="M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2"/><path d="M3 7v10a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-7a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2Z"/><circle cx="16.5" cy="14.5" r="1.1" fill="currentColor" stroke="none"/>',
    heart:'<path d="M12 20.5S3.5 15.4 3.5 9.6A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.5 2.9c0 5.8-8.5 10.9-8.5 10.9Z"/><path d="M6 12h3l1.5-2.5L13 13l1.2-1H18"/>',
    code:'<path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.5 4l-3 16"/>',
    box:'<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/>'
  };

  /* ---------- Your workspace (private, per account) ----------
     Every signed-in user gets their own workspace. A brand-new user
     starts completely empty — no seeded products, nothing shared with
     any other user. The workspace is kept in this app's own storage
     key and follows the account, so signing in again restores it. */
  var STATE_KEY = "devdeck.workspace.v1";
  var currentWorkspace = null;
  var projects = [];
  var attention = [];
  /* GitHub connection is per-device, per-session state derived
     from the provider token. It is never persisted into the
     workspace snapshot, so it never syncs to another device. */
  var githubConnected = false;
  var githubHasToken = false;
  var launchId = null;
  function persist(){
    if(!currentWorkspace) return;
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify({
        projects: projects,
        attention: attention,
        launchId: launchId,
        settings: currentWorkspace.settings || {notifications:true}
      }));
    } catch(e){ /* storage unavailable: workspace stays in memory */ }
  }
  function syncWorkspace(){
    if(!currentWorkspace) return;
    currentWorkspace.projects = projects;
    currentWorkspace.attention = attention;
    currentWorkspace.launchId = launchId;
    persist();
  }
  function loadWorkspace(){
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(STATE_KEY) || "null"); } catch(e){ saved = null; }
    if(!saved || typeof saved !== "object") saved = {};
    currentWorkspace = {
      projects: Array.isArray(saved.projects) ? saved.projects : [],
      attention: Array.isArray(saved.attention) ? saved.attention : [],
      settings: (saved.settings && typeof saved.settings === "object")
        ? saved.settings : {notifications:true},
      launchId: saved.launchId || null
    };
    projects = currentWorkspace.projects;
    attention = currentWorkspace.attention;
    launchId = currentWorkspace.launchId;
    projects.forEach(function(pr){
      if(!pr.feedback) pr.feedback = [];
      if(!pr.releases) pr.releases = [];
      if(!pr.checks) pr.checks = {};
    });
    if(launchId && !projects.filter(function(pr){ return pr.id === launchId; }).length){
      launchId = projects.length ? projects[0].id : null;
    }
    if(!launchId && projects.length) launchId = projects[0].id;
    syncWorkspace();
  }
  function clearWorkspace(){
    currentWorkspace = null;
    projects = []; attention = [];
    githubConnected = false; githubHasToken = false; launchId = null;
  }
  function renderAll(){
    persist();
    renderHome();
    renderGitHub();
    renderProjects("");
    renderAttention();
    renderLatest();
    renderTabs();
    renderLaunch();
    renderInsights();
    renderAccount();
    renderOnboarding();
  }
  function feedbackOf(p){ return p.feedback || (p.feedback = []); }
  function allFeedback(){
    var out = [];
    projects.forEach(function(p){ feedbackOf(p).forEach(function(f){ out.push({p:p, f:f}); }); });
    return out;
  }

  function esc(s){
    return String(s).replace(/[&<>"']/g, function(c){
      return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
    });
  }
  function svgIcon(path, size){
    return '<svg width="'+(size||20)+'" height="'+(size||20)+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+path+'</svg>';
  }

  /* ---------- GitHub sign-in, connection, repositories, publishing ----------
     Sign-in with GitHub asks only for identity scopes. Repository
     access is a separate explicit Connect step (see auth.js).
     The provider token stays session-only and is never written
     into the workspace snapshot. */
  var GH_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>';
  function repoLabel(p){ return p.repo ? p.repo : "No repository linked yet"; }
  var DEVDECK_URL = "https://tech-x-ventures.github.io/DevDeck/";
  function ghToken(){
    try { return (typeof auth !== "undefined" && auth && auth.getProviderToken)
      ? auth.getProviderToken() : null; } catch(e){ return null; }
  }
  function refreshGithubState(){
    var state = { connected:false, hasToken:false };
    try {
      if(typeof auth !== "undefined" && auth && auth.getGithubConnection)
        state = auth.getGithubConnection();
    } catch(e){}
    githubConnected = !!state.connected;
    githubHasToken = !!state.hasToken;
    return githubConnected;
  }
  /* True when the user has connected before (GitHub identity or
     linked repositories) but no repository token is available in
     this session — the honest "Reconnect GitHub" state. */
  function githubNeedsReconnect(){
    if(githubConnected) return false;
    /* A login-only token means GitHub sign-in happened but
       repository access was never granted yet: that is a first
       Connect, not a Reconnect. */
    if(githubHasToken) return false;
    if(typeof currentUser !== "undefined" && currentUser){
      if(currentUser.via === "github") return true;
      if(currentUser.providers &&
         currentUser.providers.indexOf("github") !== -1) return true;
    }
    return projects.some(function(pr){ return !!pr.repo; });
  }
  function ghClient(){
    if(!window.DevDeckGitHub) return null;
    return DevDeckGitHub.create({
      getToken: ghToken,
      onUnauthorized: function(){
        /* Token expired or revoked: drop it and show Reconnect. */
        try { if(auth) auth.clearProviderToken(); } catch(e){}
        refreshGithubState();
        renderGitHub(); renderLaunch(); renderAccount(); renderGithubTab();
      }
    });
  }
  function verifyRepo(repo){
    var client = ghClient();
    if(!client) return Promise.reject(new Error("GitHub is unavailable right now. Please try again in a moment."));
    return client.verifyRepo(repo);
  }
  function repoStatusText(p){
    if(!p.repo) return "";
    var bits = [];
    if(p.repoVerified){
      bits.push(p.repoPrivate ? "Private repository" : "Public repository");
      if(p.repoBranch) bits.push("default branch " + p.repoBranch);
      if(p.repoLatestRelease && p.repoLatestRelease.tag)
        bits.push("latest release " + p.repoLatestRelease.tag);
      else if(p.repoLatestChecked) bits.push("no releases yet");
      return bits.join(" · ");
    }
    return "Saved in your workspace — not checked on GitHub yet. " +
      "Connect GitHub and link it again to verify.";
  }
  function applyRepoInfo(p, info){
    p.repo = info.fullName;
    p.repoBranch = info.defaultBranch || "";
    p.repoPrivate = !!info.privateRepo;
    p.repoUrl = info.htmlUrl || "";
    p.repoVerified = true;
    p.repoCanPush = !!info.canPush;
    p.repoLatestRelease = info.latestRelease || null;
    p.repoLatestChecked = info.latestReleaseChecked !== false;
  }

  /* ---------- Navigation: category tiles + bottom nav ---------- */
  var NAV = [
    {id:"home",     label:"Home",     key:"1",
     icon:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1Z"/>'},
    {id:"projects", label:"Projects", key:"2",
     icon:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/>'},
    {id:"insights", label:"Insights", key:"3",
     icon:'<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>'},
    {id:"github",   label:"GitHub",   key:"4",
     icon:'<circle cx="6" cy="5" r="2.5"/><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="7" r="2.5"/><path d="M6 7.5v9M18 9.5c0 4.5-6 3.5-9.5 6"/>'},
    {id:"launch",   label:"Launch",   key:"5",
     icon:'<path d="M5 15c-1.5 1.2-2 5-2 5s3.8-.5 5-2"/><path d="M14 4c3-2 7-2 7-2s0 4-2 7l-8 8H7v-4l7-9Z"/><circle cx="15" cy="9" r="2"/>'}
  ];

  var cats = document.getElementById("cats");
  var bottomnav = document.getElementById("bottomnav");
  NAV.forEach(function(n){
    var b = document.createElement("button");
    b.className = "cat"; b.dataset.nav = n.id;
    b.innerHTML = '<span class="disc">'+svgIcon(n.icon,27)+'</span><span class="clabel">'+n.label+'</span>';
    b.addEventListener("click", function(){ go(n.id); });
    cats.appendChild(b);
    var m = document.createElement("button");
    m.dataset.nav = n.id;
    m.innerHTML = svgIcon(n.icon,21) + "<span>"+n.label+"</span>";
    m.addEventListener("click", function(){ go(n.id); });
    bottomnav.appendChild(m);
  });
  /* Active module persists across refresh: the URL hash
     (#projects, #insights, #github, #launch) is updated on every
     module switch, with sessionStorage as fallback (for example
     after a sign-in round-trip that clears the hash). Only the
     five modules persist; account/help/etc. leave the hash as is. */
  var MODULE_IDS = NAV.map(function(n){ return n.id; });
  function validModule(id){
    return MODULE_IDS.indexOf(id) !== -1 ? id : null;
  }
  function hashModule(){
    return validModule(String(location.hash || "").replace(/^#/, "").toLowerCase());
  }
  function storedModule(){
    try { return validModule(sessionStorage.getItem("devdeck.module")); }
    catch(e){ return null; }
  }
  function restoreModule(){
    return hashModule() || storedModule() || "home";
  }
  function persistModule(id){
    try { sessionStorage.setItem("devdeck.module", id); } catch(e){}
    try {
      history.replaceState(null, "",
        location.pathname + location.search + "#" + id);
    } catch(e){}
  }
  function go(id, keepUrl){
    /* keepUrl: initial restore must not rewrite the URL before a
       sign-in return fragment in the hash has been consumed. */
    if(validModule(id) && !keepUrl) persistModule(id);
    if(id === "insights") renderInsights();
    if(id === "github"){ renderTabs(); renderLaunch(); renderGitHub(); renderGithubTab(); }
    if(id === "launch"){ renderTabs(); renderLaunch(); renderGitHub(); }
    if(id === "account") renderAccount();
    if(id === "onboarding") renderOnboarding();
    document.querySelectorAll(".view").forEach(function(v){ v.classList.toggle("active", v.dataset.view === id); });
    document.querySelectorAll("[data-nav]").forEach(function(b){ b.classList.toggle("active", b.dataset.nav === id); });
    window.scrollTo({top:0});
  }
  document.querySelectorAll("[data-goto]").forEach(function(b){
    b.addEventListener("click", function(){ go(b.dataset.goto); });
  });
  window.addEventListener("hashchange", function(){
    if(document.body.classList.contains("logged-out")) return;
    var id = hashModule();
    if(id) go(id);
  });

  /* ---------- Toast ---------- */
  var toastEl = document.getElementById("toast"), toastTimer = null;
  function toast(msg){
    toastEl.textContent = msg;
    toastEl.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ toastEl.classList.remove("on"); }, 3400);
  }

  /* ---------- Theme (light Zomato look by default) ---------- */
  function toggleTheme(){
    var html = document.documentElement;
    html.dataset.theme = html.dataset.theme === "dark" ? "light" : "dark";
    if(typeof syncThemeSeg === "function") syncThemeSeg();
  }
  document.getElementById("themebtn").addEventListener("click", toggleTheme);
  document.getElementById("login-themebtn").addEventListener("click", toggleTheme);

  /* ---------- Product cards ---------- */
  function checkProgress(p){
    var done = CHECK_ITEMS.filter(function(c){ return p.checks[c.id]; }).length;
    return {done:done, total:CHECK_ITEMS.length};
  }
  function pendingItems(p){
    return CHECK_ITEMS.filter(function(c){ return !p.checks[c.id]; });
  }
  function cardArt(p){
    var t = TONES[p.tone % TONES.length];
    return '<svg class="art" viewBox="0 0 520 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
      '<rect width="520" height="150" fill="'+t.bg+'"/>' +
      '<circle cx="452" cy="-28" r="96" fill="'+t.soft+'"/>' +
      '<circle cx="492" cy="118" r="52" fill="'+t.soft+'" opacity=".65"/>' +
      '<circle cx="58" cy="138" r="44" fill="'+t.soft+'" opacity=".55"/>' +
      '<g transform="translate(34,34)" color="'+t.fg+'">' +
        '<svg width="82" height="82" viewBox="0 0 24 24" fill="none" stroke="'+t.fg+'" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">'+ICONS[p.icon]+'</svg>' +
      '</g>' +
      '<text x="140" y="98" font-family="Plus Jakarta Sans, sans-serif" font-size="52" font-weight="800" fill="'+t.fg+'" opacity=".28">'+esc(p.initial)+'</text>' +
    '</svg>';
  }

  /* ---------- Project Command Center (Projects tab cards) ----------
     Live status per project from the existing GitHub connection
     (github.js). Honest states only: no repository, not
     connected, or a failed check never shows invented data.
     Results are cached in memory for 60 seconds per repository
     so re-rendering cards does not spam the API. */
  var CC_TTL = 60000;
  var ccCache = {};
  function ccRelTime(iso){
    var t = Date.parse(iso || "");
    if(!t) return "";
    var mins = Math.max(0, Math.round((Date.now() - t) / 60000));
    if(mins < 1) return "just now";
    if(mins < 60) return mins + (mins === 1 ? " minute ago" : " minutes ago");
    var hrs = Math.round(mins / 60);
    if(hrs < 24) return hrs + (hrs === 1 ? " hour ago" : " hours ago");
    var days = Math.round(hrs / 24);
    if(days < 30) return days + (days === 1 ? " day ago" : " days ago");
    var months = Math.round(days / 30);
    if(months < 12) return months + (months === 1 ? " month ago" : " months ago");
    var years = Math.round(months / 12);
    return years + (years === 1 ? " year ago" : " years ago");
  }
  function ccSettle(promise){
    return promise.then(
      function(v){ return {ok:true, value:v}; },
      function(e){ return {ok:false, error:e}; });
  }
  function ccFetch(repo){
    var hit = ccCache[repo];
    if(hit && (Date.now() - hit.at) < CC_TTL) return hit.promise;
    var client = ghClient();
    if(!client) return Promise.reject(new Error("GitHub is unavailable right now."));
    var promise = Promise.all([
      ccSettle(client.verifyRepo(repo)),
      ccSettle(client.listCommits(repo, 1)),
      ccSettle(client.getPages(repo)),
      ccSettle(client.countOpenPullRequests(repo))
    ]).then(function(r){
      if(!r[0].ok) throw r[0].error;
      var info = r[0].value;
      var issues = (typeof info.openIssues === "number") ? info.openIssues : null;
      var issuesCombined = false;
      if(issues !== null && r[3].ok && typeof r[3].value === "number"){
        issues = Math.max(0, issues - r[3].value);
      } else if(issues !== null){
        issuesCombined = true;
      }
      return {
        info: info,
        commit: (r[1].ok && r[1].value && r[1].value[0]) ? r[1].value[0] : null,
        commitChecked: r[1].ok,
        pages: r[2].ok ? r[2].value : null,
        issues: issues,
        issuesCombined: issuesCombined
      };
    });
    ccCache[repo] = {at: Date.now(), promise: promise};
    promise.then(null, function(){
      if(ccCache[repo] && ccCache[repo].promise === promise)
        delete ccCache[repo];
    });
    return promise;
  }
  function ccRow(k, v){
    return '<span class="cc-row"><span class="cc-k">' + k +
      '</span><span class="cc-v">' + v + '</span></span>';
  }
  function ccNext(text){
    return '<span class="cc-next"><b>Next action:</b> ' + esc(text) + '</span>';
  }
  function ccRenderData(d){
    var site, siteState;
    if(!d.pages){
      siteState = "unknown";
      site = '<span class="cc-pill off"><span class="dot"></span>Unknown</span>';
    } else if(d.pages.live){
      siteState = "live";
      site = '<span class="cc-pill live"><span class="dot"></span>Live</span>' +
        (d.pages.url
          ? ' <a class="cc-link" href="' + esc(d.pages.url) +
            '" target="_blank" rel="noopener">' + esc(d.pages.url) + '</a>'
          : '');
    } else if(d.pages.enabled &&
        /building|queued/i.test(d.pages.status || "")){
      siteState = "building";
      site = '<span class="cc-pill building"><span class="dot"></span>Building</span>';
    } else if(d.pages.enabled){
      siteState = "unknown";
      site = '<span class="cc-pill off"><span class="dot"></span>Unknown</span>';
    } else {
      siteState = "off";
      site = '<span class="cc-pill off"><span class="dot"></span>Not hosted</span>';
    }
    var commit = d.commit
      ? esc(ccRelTime(d.commit.date) || "recently") +
        (d.commit.message
          ? '<span class="sub">' + esc(d.commit.message) + '</span>' : '')
      : (d.commitChecked ? "No commits yet" : "Unknown");
    var issues = (d.issues === null) ? "Unknown"
      : String(d.issues) +
        (d.issuesCombined ? ' <span class="sub">including pull requests</span>' : '');
    var release = (d.info.latestRelease && d.info.latestRelease.tag)
      ? esc(d.info.latestRelease.tag)
      : (d.info.latestReleaseChecked === false ? "Unknown" : "No releases yet");
    var next;
    if(siteState === "off") next = "Enable website hosting";
    else if(d.issues) next = "Review open issues";
    else if(release === "No releases yet") next = "Publish your first release";
    else next = "All clear — ship the next update";
    return ccRow("Website", site) +
      ccRow("Last commit", commit) +
      ccRow("Open issues", issues) +
      ccRow("Latest release", release) +
      ccNext(next);
  }
  function ccHydrate(el, p){
    var box = el.querySelector(".cc-body");
    if(!box) return;
    if(!p.repo){
      box.innerHTML =
        '<span class="cc-note">No repository linked yet.</span>' +
        ccNext("Link a repository");
      return;
    }
    refreshGithubState();
    if(!githubConnected){
      box.innerHTML =
        '<span class="cc-note">Connect GitHub to see live status for ' +
        esc(p.repo) + '.</span>' + ccNext("Connect GitHub");
      return;
    }
    box.innerHTML = '<span class="cc-note">Checking live status…</span>';
    ccFetch(p.repo).then(function(d){
      if(document.body.contains(box)) box.innerHTML = ccRenderData(d);
    }, function(err){
      if(!document.body.contains(box)) return;
      var msg = (err && err.message) ? err.message
        : "Could not check live status right now.";
      box.innerHTML =
        '<span class="cc-note">' + esc(msg) + '</span>' +
        ccNext("Try again in a little while");
    });
  }
  function productCard(p, showActions){
    var prog = checkProgress(p);
    var el = document.createElement("div");
    el.className = "pcard";
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
    el.setAttribute("aria-label", "Open " + p.name);
    el.innerHTML =
      '<span class="visual" style="display:block">' + cardArt(p) +
        (isLive(p)
          ? '<span class="live-pill"><span class="dot"></span>Live</span>'
          : '<span class="live-pill draft"><span class="dot"></span>Draft</span>') +
        '<span class="ver-pill">'+esc(p.version)+'</span>' +
      '</span>' +
      '<span class="body" style="display:block">' +
        '<span class="pname" style="display:block">'+esc(p.name)+'</span>' +
        '<span class="pdesc">'+esc(p.desc)+'</span>' +
        '<span class="meta" style="display:flex">' +
          '<span class="checkchip">'+svgIcon('<path d="m4.5 12.5 5 5 10-11"/>',13)+'Checklist <span class="num">'+prog.done+'/'+prog.total+'</span></span>' +
          '<span>'+esc(p.platform)+'</span>' +
          '<span class="activity">'+esc(p.activity)+'</span>' +
        '</span>' +
        (showActions
          ? '<span class="cc"><span class="cc-title">Command Center</span>' +
              '<span class="cc-body"></span></span>' +
            '<span class="card-actions">' +
              '<button type="button" class="btn" data-act="preview" aria-label="Preview '+esc(p.name)+'">' +
                '<svg class="bic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7S2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg>Preview</button>' +
              '<button type="button" class="btn" data-act="test" aria-label="Test '+esc(p.name)+'">' +
                '<svg class="bic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h6M10 3v5.5L4.8 18a2 2 0 0 0 1.8 3h10.8a2 2 0 0 0 1.8-3L14 8.5V3"/><path d="M7.5 14h9"/></svg>Test</button>' +
            '</span>'
          : '') +
      '</span>';
    el.addEventListener("click", function(e){
      if(e.target.closest && e.target.closest("a.cc-link")){
        e.stopPropagation(); return;
      }
      var btn = e.target.closest ? e.target.closest("[data-act]") : null;
      if(btn){
        e.stopPropagation();
        if(btn.dataset.act === "preview") openPreview(p);
        else openTest(p);
        return;
      }
      openDrawer(p);
    });
    el.addEventListener("keydown", function(e){
      if(e.target !== el) return;
      if(e.key === "Enter" || e.key === " "){ e.preventDefault(); openDrawer(p); }
    });
    if(showActions) ccHydrate(el, p);
    return el;
  }
  function renderHome(){
    persist();
    var empty = projects.length === 0;
    document.getElementById("home-welcome").style.display = empty ? "" : "none";
    document.getElementById("home-main").style.display = empty ? "none" : "";
    document.getElementById("projects-sub").textContent =
      "One record per product — landing page, download button and changelog read from the same place. Preview or test any product right from its card.";
    var liveCount = projects.filter(function(p){ return isLive(p); }).length;
    var done = 0, total = 0;
    projects.forEach(function(p){ var pr = checkProgress(p); done += pr.done; total += pr.total; });
    document.getElementById("stat-projects").textContent = liveCount;
    document.getElementById("stat-projects-d").textContent = liveCount
      ? "Launched and live"
      : "No products launched yet";
    document.getElementById("stat-attention").textContent = total - done;
    document.getElementById("stat-attention-d").textContent =
      (total - done) ? "Checklist items still pending" : "Nothing needs attention";
    document.getElementById("stat-checklist").textContent = total ? done + "/" + total : "—";
    document.getElementById("stat-checklist-d").textContent = total
      ? "Across your " + projects.length + " product" + (projects.length > 1 ? "s" : "")
      : "Starts with your first project";
    var fbAll = allFeedback();
    var fbNew = fbAll.filter(function(x){ return x.f.status === "New"; }).length;
    document.getElementById("stat-feedback").textContent = fbAll.length;
    document.getElementById("stat-feedback-d").textContent = fbAll.length
      ? fbNew + " new · " + fbAll.filter(function(x){ return x.f.status === "Fixed"; }).length + " fixed"
      : "No feedback received yet";
    document.getElementById("attention-count").textContent = attention.length + " open";
  }
  function renderProjects(filter){
    var home = document.getElementById("home-cards");
    var all = document.getElementById("all-cards");
    home.innerHTML = ""; all.innerHTML = "";
    var shown = 0;
    projects.forEach(function(p){
      home.appendChild(productCard(p));
      var hay = (p.name+" "+p.desc+" "+p.version+" "+(p.repo||"")+" "+p.platform+" "+
        p.releases.map(function(r){ return r.v+" "+r.note; }).join(" ")+" "+
        feedbackOf(p).map(function(f){ return f.type+" "+f.message; }).join(" ")).toLowerCase();
      if(!filter || hay.indexOf(filter) > -1){
        all.appendChild(productCard(p, true)); shown++;
      }
    });
    var isEmpty = projects.length === 0;
    document.getElementById("projects-empty").style.display = isEmpty ? "block" : "none";
    document.getElementById("noresults").style.display = (!isEmpty && !shown) ? "block" : "none";
    all.style.display = shown ? "" : "none";
    renderHome();
  }
  document.getElementById("searchbox").addEventListener("input", function(e){
    renderProjects(e.target.value.trim().toLowerCase());
    if(e.target.value.trim()) go("projects");
  });

  /* ---------- Attention + latest releases ---------- */
  var warnIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 10v4M12 17.5h.01"/></svg>';
  function renderAttention(){
    document.getElementById("attention").innerHTML = attention.length ? attention.map(function(a){
      return '<div class="listrow"><div class="ic">'+warnIcon+'</div>' +
        '<div><div class="t">'+esc(a.t)+'</div><div class="s">'+esc(a.s)+'</div></div></div>';
    }).join("") : '<div class="empty"><div class="big">Nothing needs attention</div><p>Open items across your products will appear here.</p></div>';
  }
  function renderLatest(){
    document.getElementById("latest-releases").innerHTML = projects.map(function(p){
      var t = TONES[p.tone % TONES.length];
      return '<div class="listrow" style="align-items:center">' +
        '<div class="plogo" style="background:'+t.fg+'">'+esc(p.initial)+'</div>' +
        '<div style="min-width:0"><div class="t">'+esc(p.name)+' <span class="mono" style="color:var(--faint)">'+esc(p.version)+'</span></div>' +
        '<div class="s">' + (isLive(p) ? "Download button points here" : "Draft — not launched yet") + '</div></div>' +
        '<span class="right status ' + (isLive(p) ? "live" : "") + '"><span class="dot"></span>' + (isLive(p) ? "Live" : "Draft") + '</span></div>';
    }).join("");
  }

  /* ---------- GitHub monitoring tab ----------
     Read-only monitoring of the connected GitHub account:
     account summary, repositories, recent commits, releases
     and what needs attention. Real GitHub API data only, with
     the session token; nothing is stored or synced. Requests
     are capped (top repositories only for commits, releases
     and pull-request counts) so the API is not hammered. */
  var ghMon = { loading:false, error:"", data:null, checkedAt:null,
                filter:"" };
  function ghRelTime(iso){
    if(!iso) return "";
    var t = new Date(iso).getTime();
    if(isNaN(t)) return "";
    var mins = Math.max(0, Math.round((Date.now() - t) / 60000));
    if(mins < 1) return "just now";
    if(mins < 60) return mins + (mins === 1 ? " minute ago" : " minutes ago");
    var hrs = Math.round(mins / 60);
    if(hrs < 24) return hrs + (hrs === 1 ? " hour ago" : " hours ago");
    var days = Math.round(hrs / 24);
    if(days < 30) return days + (days === 1 ? " day ago" : " days ago");
    var months = Math.round(days / 30);
    if(months < 12) return months + (months === 1 ? " month ago" : " months ago");
    var years = Math.round(months / 12);
    return years + (years === 1 ? " year ago" : " years ago");
  }
  function ghCheckedText(){
    if(ghMon.loading) return "Checking GitHub…";
    if(!ghMon.checkedAt) return "";
    var d = new Date(ghMon.checkedAt);
    var hh = ("0" + d.getHours()).slice(-2);
    var mm = ("0" + d.getMinutes()).slice(-2);
    return "Checked at " + hh + ":" + mm +
      " — data is read from GitHub when you open or refresh this tab.";
  }
  function ghLinkedProducts(){
    var map = {};
    projects.forEach(function(p){
      if(p.repo) map[String(p.repo).toLowerCase()] = p.name;
    });
    return map;
  }
  function ghExtLink(url, label){
    if(!url) return esc(label);
    return '<a href="' + esc(url) + '" target="_blank" ' +
      'rel="noopener noreferrer">' + esc(label) + '</a>';
  }
  function renderGithubTab(force){
    var body = document.getElementById("ghmon-body");
    var checked = document.getElementById("ghmon-checked");
    if(!body) return;
    refreshGithubState();
    if(checked) checked.textContent = ghCheckedText();
    if(!githubConnected){
      var reconnect = githubNeedsReconnect();
      body.innerHTML =
        '<div class="panel empty"><div class="big">' +
        (reconnect ? "Reconnect GitHub to monitor it here"
                   : "Connect GitHub to monitor it here") + '</div>' +
        '<p>Your account, repositories, recent commits, releases ' +
        'and open work will show here, read live from GitHub. ' +
        'Nothing is shown until GitHub is connected in this session.</p>' +
        '<p style="margin-top:16px"><button type="button" ' +
        'class="btn dark" id="ghmon-connect">' + GH_ICON +
        (reconnect ? "Reconnect GitHub" : "Connect GitHub") +
        '</button></p></div>';
      var cb = document.getElementById("ghmon-connect");
      if(cb) cb.addEventListener("click", function(){ openGitHub("github"); });
      return;
    }
    if(!ghMon.data && !ghMon.loading) loadGithubMonitor();
    else if(force && !ghMon.loading) loadGithubMonitor();
    paintGithubMonitor();
  }
  function loadGithubMonitor(){
    var client = ghClient();
    var required = ["getUser", "listRepos", "listCommits",
      "listReleases", "countOpenPullRequests"];
    var ready = !!client && required.every(function(name){
      return typeof client[name] === "function";
    });
    if(!ready){
      // An older cached github.js can lack the monitoring methods;
      // never sit on "Checking GitHub…" — say so and offer retry.
      ghMon.loading = false;
      ghMon.error = "DevDeck could not load its GitHub tools. " +
        "Refresh the page and try again.";
      paintGithubMonitor();
      return;
    }
    ghMon.loading = true; ghMon.error = "";
    var checked = document.getElementById("ghmon-checked");
    if(checked) checked.textContent = ghCheckedText();
    paintGithubMonitor();
    function fail(err){
      ghMon.loading = false;
      ghMon.error = (err && err.message) ? err.message
        : "Could not load your GitHub data. Please try again.";
      paintGithubMonitor();
    }
    var first;
    try {
      first = Promise.all([client.getUser(), client.listRepos()]);
    } catch (err) {
      fail(err);
      return;
    }
    first
    .then(function(res){
      var user = res[0], repos = res[1].repos || [];
      var capped = !!res[1].capped;
      var linked = ghLinkedProducts();
      var top = repos.slice(0, 5);
      var releaseRepos = repos.filter(function(r){
        return linked[String(r.fullName || "").toLowerCase()];
      });
      if(!releaseRepos.length) releaseRepos = top;
      releaseRepos = releaseRepos.slice(0, 5);
      function settle(makePromise, fallback){
        var promise;
        try { promise = makePromise(); }
        catch (e) { return Promise.resolve(fallback); }
        return Promise.resolve(promise).then(function(v){ return v; },
          function(){ return fallback; });
      }
      var jobs = [];
      top.forEach(function(r){
        jobs.push(settle(function(){ return client.listCommits(r.fullName, 3); }, null)
          .then(function(commits){
            return { kind:"commits", repo:r.fullName, value:commits };
          }));
        jobs.push(settle(function(){ return client.countOpenPullRequests(r.fullName); }, null)
          .then(function(count){
            return { kind:"prs", repo:r.fullName, value:count };
          }));
      });
      releaseRepos.forEach(function(r){
        jobs.push(settle(function(){ return client.listReleases(r.fullName, 2); }, null)
          .then(function(rels){
            return { kind:"releases", repo:r.fullName, value:rels };
          }));
      });
      return Promise.all(jobs).then(function(results){
        var commits = [], releases = [], prCounts = {}, partial = false;
        results.forEach(function(item){
          if(item.value === null){ partial = true; return; }
          if(item.kind === "commits"){
            item.value.forEach(function(c){
              c.repo = item.repo; commits.push(c);
            });
          } else if(item.kind === "releases"){
            item.value.forEach(function(r){
              r.repo = item.repo; releases.push(r);
            });
          } else if(item.kind === "prs"){
            prCounts[item.repo] = item.value;
          }
        });
        commits.sort(function(a, b){
          return String(b.date).localeCompare(String(a.date));
        });
        releases.sort(function(a, b){
          return String(b.publishedAt).localeCompare(String(a.publishedAt));
        });
        ghMon.data = { user:user, repos:repos, capped:capped,
          commits:commits.slice(0, 12), releases:releases.slice(0, 8),
          prCounts:prCounts, partial:partial };
        ghMon.checkedAt = Date.now();
        ghMon.loading = false;
        paintGithubMonitor();
      });
    }).catch(fail);
  }
  function paintGithubMonitor(){
    var body = document.getElementById("ghmon-body");
    var checked = document.getElementById("ghmon-checked");
    if(!body) return;
    if(checked) checked.textContent = ghCheckedText();
    if(ghMon.loading && !ghMon.data){
      body.innerHTML = '<div class="panel empty"><div class="big">' +
        'Checking GitHub…</div><p>Reading your account and ' +
        'repositories from GitHub.</p></div>';
      return;
    }
    if(ghMon.error && !ghMon.data){
      body.innerHTML = '<div class="panel empty"><div class="big">' +
        'Could not check GitHub</div><p class="ghmon-err">' +
        esc(ghMon.error) + '</p><p style="margin-top:16px">' +
        '<button type="button" class="btn primary" id="ghmon-retry">' +
        'Try again</button></p></div>';
      var rb = document.getElementById("ghmon-retry");
      if(rb) rb.addEventListener("click", function(){ loadGithubMonitor(); });
      return;
    }
    var d = ghMon.data;
    if(!d) return;
    var linked = ghLinkedProducts();
    var u = d.user || {};
    var pubCount = d.repos.filter(function(r){ return !r.privateRepo; }).length;
    var privCount = d.repos.length - pubCount;
    var openTotal = d.repos.reduce(function(n, r){
      return n + (r.openIssues || 0); }, 0);
    var html = "";
    if(ghMon.error){
      html += '<p class="ghmon-note ghmon-err" style="margin:0 0 12px">' +
        esc(ghMon.error) + ' Showing the last checked data.</p>';
    }
    if(d.partial){
      html += '<p class="ghmon-note" style="margin:0 0 12px">Some ' +
        'details could not be loaded from GitHub this time, so a ' +
        'few sections may be incomplete. Refresh to try again.</p>';
    }
    /* Account summary */
    html += '<div class="panel"><div class="ghmon-acct">' +
      (u.avatarUrl
        ? '<img src="' + esc(u.avatarUrl) + '" alt="" loading="lazy">'
        : '') +
      '<div><div class="who">' +
      ghExtLink(u.htmlUrl, u.name || u.login || "GitHub account") +
      '</div><div class="sub">' +
      (u.login ? "@" + esc(u.login) + " · " : "") +
      d.repos.length + (d.repos.length === 1 ? " repository" : " repositories") +
      " visible to DevDeck (" + pubCount + " public, " + privCount +
      " private)" +
      (u.totalPrivateRepos !== null && u.totalPrivateRepos !== undefined
        ? " · " + u.totalPrivateRepos + " private on your account" : "") +
      '</div></div>' +
      '<div class="ghmon-stats">' +
      '<span class="tag">' + openTotal + ' open issues &amp; PRs</span>' +
      '<span class="tag">' + d.repos.filter(function(r){
          return linked[String(r.fullName || "").toLowerCase()];
        }).length + ' linked to products</span>' +
      '</div></div></div>';
    /* Needs attention */
    var quietMs = 30 * 24 * 60 * 60 * 1000;
    var attentionRows = [];
    d.repos.forEach(function(r){
      var prs = d.prCounts[r.fullName];
      if(prs) attentionRows.push({ repo:r,
        text:prs + (prs === 1 ? " open pull request" : " open pull requests") });
      else if(r.openIssues) attentionRows.push({ repo:r,
        text:r.openIssues + " open issues & pull requests" });
      var last = new Date(r.pushedAt || r.updatedAt || "").getTime();
      if(last && (Date.now() - last) > quietMs && !r.archived){
        attentionRows.push({ repo:r,
          text:"Quiet — no push in over 30 days (last " +
            ghRelTime(r.pushedAt || r.updatedAt) + ")" });
      }
    });
    html += '<h2 class="secttl">Needs attention</h2>' +
      '<p class="secsub">Open work and quiet repositories, from GitHub just now.</p>' +
      '<div class="panel">' +
      (attentionRows.length ? attentionRows.slice(0, 12).map(function(a){
        return '<div class="ghmon-row"><div class="main"><div class="t">' +
          ghExtLink(a.repo.htmlUrl, a.repo.fullName) +
          '</div><div class="s">' + esc(a.text) + '</div></div>' +
          '<span class="tag red">Check</span></div>';
      }).join("")
      : '<div class="empty"><div class="big">Nothing needs attention</div>' +
        '<p>No open issues or pull requests in the repositories ' +
        'checked, and none has been quiet for over 30 days.</p></div>') +
      '</div>';
    /* Repositories */
    var filter = ghMon.filter.trim().toLowerCase();
    var shown = d.repos.filter(function(r){
      if(!filter) return true;
      return (r.fullName + " " + (r.description || "") + " " +
        (r.language || "")).toLowerCase().indexOf(filter) > -1;
    });
    html += '<h2 class="secttl">Repositories</h2>' +
      '<p class="secsub">Most recently updated first' +
      (d.capped ? " — showing the first 100 GitHub returned" : "") +
      '.</p>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px">' +
      '<div class="ghmon-search"><input id="ghmon-search" type="search" ' +
      'placeholder="Search repositories" aria-label="Search repositories" ' +
      'value="' + esc(ghMon.filter) + '"></div></div>' +
      '<div class="panel">' +
      (shown.length ? shown.map(function(r){
        var product = linked[String(r.fullName || "").toLowerCase()];
        var meta = [];
        meta.push('<span class="tag' + (r.privateRepo ? "" : " red") + '">' +
          (r.privateRepo ? "Private" : "Public") + '</span>');
        if(product) meta.push('<span class="tag red">Linked to ' +
          esc(product) + '</span>');
        if(r.archived) meta.push('<span class="tag">Archived</span>');
        if(r.fork) meta.push('<span class="tag">Fork</span>');
        var bits = [];
        if(r.defaultBranch) bits.push("branch " + r.defaultBranch);
        if(r.language) bits.push(r.language);
        bits.push("★ " + (r.stars || 0));
        bits.push("forks " + (r.forks || 0));
        if(r.openIssues) bits.push(r.openIssues + " open");
        var prs = d.prCounts[r.fullName];
        if(prs !== undefined && prs !== null)
          bits.push(prs + " open PRs");
        var when = ghRelTime(r.pushedAt || r.updatedAt);
        if(when) bits.push("updated " + when);
        return '<div class="ghmon-row"><div class="main"><div class="t">' +
          ghExtLink(r.htmlUrl, r.fullName) + '</div>' +
          (r.description
            ? '<div class="s">' + esc(r.description) + '</div>' : "") +
          '<div class="s">' + esc(bits.join(" · ")) + '</div></div>' +
          '<div class="meta">' + meta.join("") + '</div></div>';
      }).join("")
      : '<div class="empty"><div class="big">' +
        (d.repos.length ? "No repositories match your search"
                        : "No repositories yet") + '</div><p>' +
        (d.repos.length
          ? "Try a different search."
          : "Create a repository from the GitHub tab, or on GitHub, " +
            "and it will appear here.") + '</p></div>') +
      '</div>';
    /* Recent commits */
    html += '<h2 class="secttl">Recent activity</h2>' +
      '<p class="secsub">Latest commits across your most recently ' +
      'updated repositories.</p><div class="panel">' +
      (d.commits.length ? d.commits.map(function(c){
        var who = c.authorLogin || c.authorName || "";
        return '<div class="ghmon-row"><div class="main"><div class="t">' +
          ghExtLink(c.htmlUrl, c.message || "(no commit message)") +
          '</div><div class="s">' + esc(c.repo) +
          (who ? " · " + esc(who) : "") +
          (c.date ? " · " + esc(ghRelTime(c.date)) : "") +
          '</div></div>' +
          (c.shortSha ? '<span class="tag">' + esc(c.shortSha) +
            '</span>' : "") + '</div>';
      }).join("")
      : '<div class="empty"><div class="big">No recent commits found</div>' +
        '<p>Commits will appear here once your repositories have them.</p></div>') +
      '</div>';
    /* Releases */
    html += '<h2 class="secttl">Releases</h2>' +
      '<p class="secsub">Latest releases from your linked product ' +
      'repositories.</p><div class="panel">' +
      (d.releases.length ? d.releases.map(function(r){
        return '<div class="ghmon-row"><div class="main"><div class="t">' +
          ghExtLink(r.htmlUrl, (r.name || r.tag) + " — " + r.repo) +
          '</div><div class="s">' +
          (r.publishedAt ? esc(ghRelTime(r.publishedAt)) : "") +
          (r.draft ? " · draft" : "") +
          (r.prerelease ? " · pre-release" : "") +
          '</div></div><span class="tag red">' + esc(r.tag) +
          '</span></div>';
      }).join("")
      : '<div class="empty"><div class="big">No releases yet</div>' +
        '<p>Publish a release from the Launch tab and it will ' +
        'appear here.</p></div>') +
      '</div>';
    body.innerHTML = html;
    var search = document.getElementById("ghmon-search");
    if(search){
      search.addEventListener("input", function(){
        ghMon.filter = search.value;
        var pos = search.selectionStart;
        paintGithubMonitor();
        var again = document.getElementById("ghmon-search");
        if(again){
          again.focus();
          try { again.setSelectionRange(pos, pos); } catch(e){}
        }
      });
    }
  }
  document.getElementById("ghmon-refresh")
    .addEventListener("click", function(){
      refreshGithubState();
      if(!githubConnected){ renderGithubTab(); return; }
      loadGithubMonitor();
    });

  /* ---------- Insights (derived only from known product data) ---------- */
  function isLive(p){ return !!(p.releases.length && p.releases[0].state === "Live"); }
  function renderInsights(){
    persist();
    var empty = projects.length === 0;
    document.getElementById("insights-empty").style.display = empty ? "" : "none";
    document.getElementById("insights-main").style.display = empty ? "none" : "";
    if(empty){
      ["ins-summary","ins-products","ins-chart-products","ins-chart-items","ins-versions","ins-attention"].forEach(function(id){
        document.getElementById(id).innerHTML = "";
      });
      document.getElementById("ins-chart-tag").textContent = "";
      document.getElementById("ins-attention-count").textContent = "";
      return;
    }
    var totalDone = 0, totalItems = 0, liveCount = 0, repoCount = 0;
    projects.forEach(function(p){
      var prog = checkProgress(p);
      totalDone += prog.done; totalItems += prog.total;
      if(isLive(p)) liveCount++;
      if(p.repo) repoCount++;
    });
    var pct = totalItems ? Math.round(totalDone / totalItems * 100) : 0;

    /* Needs attention, built from the same state the rest of the app shows */
    var open = [];
    var phonePending = projects.filter(function(p){ return !p.checks.phonetest; });
    if(phonePending.length){
      open.push({t:"Real-phone test pending on " + phonePending.length + " product" + (phonePending.length > 1 ? "s" : ""),
        s:phonePending.map(function(p){ return p.name; }).join(", ") +
          " — downloading and installing on a real phone is still to be checked."});
    }
    projects.filter(function(p){ return !p.liveUrl; }).forEach(function(p){
      open.push({t:"Live link not added for " + p.name,
        s:isLive(p)
          ? p.name + " is live, but its exact live link is not recorded in DevDeck yet, so Preview has nothing honest to open."
          : p.name + " has no live link recorded yet. Add it when the product goes live.",
        act:"preview", id:p.id, label:"Add live link"});
    });
    if(!githubConnected){
      open.push({t: githubNeedsReconnect() ? "Reconnect GitHub" : "GitHub not connected",
        s:"Connect GitHub to create or link real repositories, upload and edit files, and publish releases from the Launch tab. The connection stays on this device for this session.",
        act:"connect", label: githubNeedsReconnect() ? "Reconnect GitHub" : "Connect GitHub"});
    }
    var noRepo = projects.filter(function(p){ return !p.repo; });
    if(noRepo.length){
      open.push({t:"No repository linked for " + noRepo.length + " product" + (noRepo.length > 1 ? "s" : ""),
        s:noRepo.map(function(p){ return p.name; }).join(", ") +
          " — link one repository per product in the GitHub tab before launching.",
        act:"launch", label:"Open Launch"});
    }

    document.getElementById("ins-summary").innerHTML =
      '<div class="cell"><div class="k">Live products</div><div class="v">' + liveCount + '</div>' +
        '<div class="d">' + (liveCount ? "Launched and live" : "No products launched yet") + '</div></div>' +
      '<div class="cell"><div class="k">Checklist progress</div><div class="v">' + totalDone + '/' + totalItems + '</div>' +
        '<div class="d">' + pct + '% complete across ' + projects.length + ' products</div>' +
        '<div class="bar" style="margin-top:10px"><i style="width:' + pct + '%"></i></div></div>' +
      '<div class="cell"><div class="k">Pending items</div><div class="v"><span class="accent">' + open.length + '</span></div>' +
        '<div class="d">Listed under Needs attention below</div></div>' +
      '<div class="cell"><div class="k">Repositories linked</div><div class="v">' + repoCount + '/' + projects.length + '</div>' +
        '<div class="d">' + (githubConnected
          ? "GitHub connected — launches publish real releases"
          : "Connect GitHub to publish real releases") + '</div></div>';

    document.getElementById("ins-products").innerHTML = projects.map(function(p){
      var t = TONES[p.tone % TONES.length];
      var prog = checkProgress(p);
      var pend = pendingItems(p);
      var pPct = prog.total ? Math.round(prog.done / prog.total * 100) : 0;
      return '<div class="ins-card">' +
        '<div class="ins-head"><div class="plogo" style="background:' + t.fg + '">' + esc(p.initial) + '</div>' +
          '<div style="min-width:0"><div class="ins-name">' + esc(p.name) + '</div>' +
          '<div class="ins-desc">' + esc(p.desc) + '</div></div></div>' +
        '<div class="ins-pills">' +
          (isLive(p) ? '<span class="pill green">● Live</span>' : '<span class="pill gray">Draft</span>') +
          '<span class="pill gray"><span class="mono">' + esc(p.version) + '</span></span>' +
          '<span class="pill ' + (pend.length ? "amber" : "green") + '">Checklist ' + prog.done + '/' + prog.total + '</span>' +
        '</div>' +
        '<div class="ins-check"><div class="bar"><i class="' + (pend.length ? "" : "green") + '" style="width:' + pPct + '%"></i></div>' +
          '<span class="num">' + prog.done + '/' + prog.total + ' · ' + pPct + '%</span></div>' +
        '<div class="ins-pending' + (pend.length ? "" : " done") + '">' +
          (pend.length ? "Pending: " + esc(pend.map(function(c){ return c.t; }).join(", ")) : "Checklist complete") + '</div>' +
        '<div class="ins-rows">' +
          '<div class="ins-row"><span class="k">Last activity</span><span class="v">' + esc(p.activity) + ' · <span class="mono">' + esc(p.releases[0] ? p.releases[0].v : p.version) + '</span></span></div>' +
          '<div class="ins-row"><span class="k">Feedback</span><span class="v">' +
            (feedbackOf(p).length
              ? feedbackOf(p).length + ' received · ' + feedbackOf(p).filter(function(f){ return f.status === "New"; }).length + ' new'
              : "No feedback yet") + '</span></div>' +
          '<div class="ins-row"><span class="k">Repository</span><span class="v">' +
            (p.repo ? '<span class="mono">' + esc(p.repo) + '</span>' : "No repository linked yet") + '</span></div>' +
          '<div class="ins-row"><span class="k">Live link</span><span class="v">' +
            (p.liveUrl ? '<span class="mono">' + esc(p.liveUrl) + '</span>' : "Not added yet") + '</span></div>' +
        '</div>' +
        '<div class="ins-actions">' +
          '<button type="button" class="btn" data-ins-preview="' + esc(p.id) + '">Preview</button>' +
          '<button type="button" class="btn" data-ins-launch="' + esc(p.id) + '">Open in Launch</button>' +
        '</div></div>';
    }).join("");
    document.querySelectorAll("[data-ins-preview]").forEach(function(b){
      b.addEventListener("click", function(){
        var p = projects.filter(function(x){ return x.id === b.dataset.insPreview; })[0];
        if(p) openPreview(p);
      });
    });
    document.querySelectorAll("[data-ins-launch]").forEach(function(b){
      b.addEventListener("click", function(){ selectLaunch(b.dataset.insLaunch); go("launch"); });
    });

    document.getElementById("ins-chart-tag").textContent = totalDone + " of " + totalItems + " done";
    document.getElementById("ins-chart-products").innerHTML = projects.map(function(p){
      var prog = checkProgress(p);
      var pPct = prog.total ? Math.round(prog.done / prog.total * 100) : 0;
      return '<div class="bar-row"><span class="bl">' + esc(p.name) + '</span>' +
        '<span class="bar"><i class="' + (prog.done === prog.total ? "green" : "") + '" style="width:' + pPct + '%"></i></span>' +
        '<span class="bv">' + prog.done + '/' + prog.total + ' · ' + pPct + '%</span></div>';
    }).join("");
    document.getElementById("ins-chart-items").innerHTML = CHECK_ITEMS.map(function(c){
      var done = projects.filter(function(p){ return p.checks[c.id]; }).length;
      var iPct = projects.length ? Math.round(done / projects.length * 100) : 0;
      return '<div class="bar-row"><span class="bl">' + esc(c.t) + '</span>' +
        '<span class="bar"><i class="' + (done === projects.length ? "green" : "") + '" style="width:' + iPct + '%"></i></span>' +
        '<span class="bv">' + done + '/' + projects.length + '</span></div>';
    }).join("");

    document.getElementById("ins-versions").innerHTML = projects.map(function(p){
      var t = TONES[p.tone % TONES.length];
      return '<div class="listrow" style="align-items:center">' +
        '<div class="plogo" style="background:' + t.fg + '">' + esc(p.initial) + '</div>' +
        '<div style="min-width:0"><div class="t">' + esc(p.name) + ' <span class="mono" style="color:var(--faint)">' + esc(p.version) + '</span></div>' +
        '<div class="s">' + (isLive(p) ? "Download button points here" : "Draft — not launched yet") + '</div></div>' +
        '<span class="right status ' + (isLive(p) ? "live" : "") + '"><span class="dot"></span>' + (isLive(p) ? "Live" : "Draft") + '</span></div>';
    }).join("");

    document.getElementById("ins-attention-count").textContent = open.length + " open";
    document.getElementById("ins-attention").innerHTML = open.length ? open.map(function(a, i){
      return '<div class="listrow"><div class="ic">' + warnIcon + '</div>' +
        '<div style="min-width:0"><div class="t">' + esc(a.t) + '</div><div class="s">' + esc(a.s) + '</div></div>' +
        (a.act ? '<span class="right"><button type="button" class="btn small" data-ins-act="' + i + '">' + esc(a.label) + '</button></span>' : '') +
        '</div>';
    }).join("") : '<div class="empty"><div class="big">Nothing needs attention</div><p>Every checklist item is done, every live link and repository is in place.</p></div>';
    var fbAll = allFeedback();
    document.getElementById("ins-feedback-mv").textContent = fbAll.length
      ? fbAll.length + " received" : "No feedback yet";
    document.getElementById("ins-feedback-p").textContent = fbAll.length
      ? fbAll.filter(function(x){ return x.f.status === "New"; }).length + " new, " +
        fbAll.filter(function(x){ return x.f.status === "Seen"; }).length + " seen, " +
        fbAll.filter(function(x){ return x.f.status === "Fixed"; }).length +
        " fixed — counted from your own inbox in the Launch tab."
      : "Bug reports and user feedback land in the inbox per product — new, seen, fixed. Counts from your own inbox show here.";
    document.querySelectorAll("[data-ins-act]").forEach(function(b){
      b.addEventListener("click", function(){
        var a = open[Number(b.dataset.insAct)];
        if(!a) return;
        if(a.act === "connect") openGitHub("insights");
        else if(a.act === "launch") go("launch");
        else if(a.act === "preview"){
          var p = projects.filter(function(x){ return x.id === a.id; })[0];
          if(p) openPreview(p);
        }
      });
    });
  }

  /* ---------- GitHub cards, repo linking ---------- */
  function ghCardHTML(){
    if(githubConnected){
      return '<div class="gh-main"><h3>GitHub connected <span class="pill green">Connected</span></h3>' +
        '<p>Create or link a repository for each product, upload and edit its files, and turn on website hosting here in the GitHub tab; publish real releases from the Launch tab. DevDeck changes GitHub only when you confirm.</p></div>' +
        '<button type="button" class="btn" data-gh="disconnect">Disconnect</button>';
    }
    var reconnect = githubNeedsReconnect();
    return '<div class="gh-main"><h3>' +
      (reconnect ? "Reconnect GitHub" : "Connect GitHub") + '</h3>' +
      '<p>' + (reconnect
        ? "Your GitHub connection is not available in this session — it stays on this device for one session at a time. Reconnect to create or link repositories, use Files and publish releases."
        : "Create or link real repositories, upload and edit files, and publish real releases from DevDeck. Repository access is asked for only in this step, on GitHub's own consent screen — signing in with GitHub alone does not grant it.") +
      '</p></div>' +
      '<button type="button" class="btn dark" data-gh="connect">'+GH_ICON+
      (reconnect ? "Reconnect GitHub" : "Connect GitHub")+'</button>';
  }
  function renderGitHub(){
    refreshGithubState();
    ["gh-home","gh-github"].forEach(function(id){
      var el = document.getElementById(id);
      if(!el) return;
      el.innerHTML = ghCardHTML();
      el.querySelectorAll("[data-gh]").forEach(function(b){
        b.addEventListener("click", function(){
          if(b.dataset.gh === "connect") openGitHub();
          else disconnectGitHub();
        });
      });
    });
  }
  var githubReturn = null;
  function openGitHub(returnTo){
    githubReturn = returnTo || null;
    refreshGithubState();
    var reconnect = githubNeedsReconnect();
    document.getElementById("github-modal-sub").textContent = githubConnected
      ? "GitHub is connected in this session. You can create or link repositories and upload and edit files in the GitHub tab, and publish releases from the Launch tab."
      : (reconnect
        ? "Reconnect GitHub to create or link repositories, use Files and publish releases. The connection stays on this device for this session, so reconnecting after a new sign-in, a new browser session or on another device is normal."
        : "Connect GitHub to create or link real repositories, upload and edit files, and publish real releases from DevDeck.");
    document.getElementById("github-modal-note").innerHTML =
      svgIcon('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',18) +
      '<div>' + (githubConnected
        ? "<b>Connected.</b> Disconnecting here removes the connection from this device. To revoke DevDeck's access completely, remove it in your GitHub settings under Applications."
        : "<b>You stay in control.</b> GitHub asks for repository permission on its own consent screen. DevDeck never sees your GitHub password, changes a repository only when you create, upload, edit, delete, launch, or turn hosting on or off and confirm, and you can revoke access anytime in your GitHub settings under Applications.") +
      '</div>';
    document.getElementById("github-continue").innerHTML = githubConnected
      ? "Disconnect GitHub"
      : GH_ICON + (reconnect ? "Reconnect GitHub" : "Connect GitHub");
    openModal("github-modal");
  }
  function startGithubConnect(btn){
    if(typeof auth === "undefined" || !auth || !auth.connectGitHub){
      toast("GitHub connection is unavailable right now. Please try again in a moment.");
      return;
    }
    if(btn){ btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Opening GitHub…'; }
    auth.connectGitHub(DEVDECK_URL).then(function(){
      /* Browser is navigating to GitHub; nothing more to do here. */
    }, function(err){
      if(btn){ btn.disabled = false; }
      closeModals();
      toast(err && err.message ? err.message
        : "GitHub connection could not start. Please try again.");
      renderGitHub(); renderAccount();
    });
  }
  function disconnectGitHub(){
    if(typeof auth !== "undefined" && auth) auth.clearProviderToken();
    refreshGithubState();
    renderGitHub(); renderLaunch(); renderInsights(); renderAccount(); renderOnboarding();
    ghMon.data = null; ghMon.checkedAt = null; renderGithubTab();
    toast("GitHub disconnected on this device. Linked repositories stay saved; launching pauses until you reconnect. To revoke access completely, remove DevDeck in your GitHub settings under Applications.");
  }
  document.getElementById("github-continue").addEventListener("click", function(){
    refreshGithubState();
    if(githubConnected){
      closeModals();
      disconnectGitHub();
      return;
    }
    startGithubConnect(this);
  });

  var repoProject = null, repoReturn = null;
  var repoCreatePrivate = true;
  function setRepoMode(create){
    document.getElementById("repo-mode-link").classList.toggle("active", !create);
    document.getElementById("repo-mode-create").classList.toggle("active", create);
    document.getElementById("repo-link-view").style.display = create ? "none" : "";
    document.getElementById("repo-create-view").style.display = create ? "" : "none";
    document.getElementById("repo-error").innerHTML = "";
    if(repoProject){
      document.getElementById("repo-title").textContent = create
        ? "Create repository — " + repoProject.name
        : (repoProject.repo ? "Change repository — " : "Link repository — ") + repoProject.name;
    }
  }
  function setRepoVisibility(privateRepo){
    repoCreatePrivate = !!privateRepo;
    document.getElementById("repo-vis-private").classList.toggle("active", repoCreatePrivate);
    document.getElementById("repo-vis-public").classList.toggle("active", !repoCreatePrivate);
  }
  document.getElementById("repo-mode-link").addEventListener("click", function(){ setRepoMode(false); });
  document.getElementById("repo-mode-create").addEventListener("click", function(){ setRepoMode(true); });
  document.getElementById("repo-vis-private").addEventListener("click", function(){ setRepoVisibility(true); });
  document.getElementById("repo-vis-public").addEventListener("click", function(){ setRepoVisibility(false); });
  function openRepo(p, returnTo){
    repoProject = p; repoReturn = returnTo || null;
    refreshGithubState();
    setRepoMode(false);
    setRepoVisibility(true);
    document.getElementById("repo-create-name").value =
      window.DevDeckGitHub ? DevDeckGitHub.sanitizeRepoName(p.name) : p.name;
    document.getElementById("repo-create-desc").value = p.desc || "";
    document.getElementById("repo-create-btn").textContent =
      githubConnected ? "Create repository" : "Connect GitHub";
    document.getElementById("repo-create-note").textContent = githubConnected
      ? "DevDeck creates the repository on your GitHub account with a README, then links and verifies it for this product. Private means only people you give access can see it."
      : "Connect GitHub first — creating a repository needs your GitHub connection in this session. After connecting, come back here and create it from DevDeck.";
    document.getElementById("repo-title").textContent = (p.repo ? "Change repository — " : "Link repository — ") + p.name;
    document.getElementById("repo-sub").textContent = githubConnected
      ? "Link a repository you already have, or create a new one on your GitHub account — both from DevDeck. DevDeck checks the repository on GitHub before linking, so launches and files go to a real repository."
      : "Connect GitHub to pick, verify or create a real repository. Until then you can save the repository name only — it will not be checked on GitHub, and launching stays paused.";
    var repoInput = document.getElementById("repo-input");
    repoInput.placeholder = "owner/repository-name";
    repoInput.value = p.repo || "";
    document.getElementById("repo-error").innerHTML = "";
    document.getElementById("repo-note").textContent = githubConnected
      ? "DevDeck shows the repository's visibility, default branch and latest release after checking. It does not guess repository names."
      : "Saving a name only does not connect GitHub and does not check that the repository exists.";
    var saveBtn = document.getElementById("repo-save");
    saveBtn.textContent = githubConnected ? "Verify and link" : "Connect GitHub";
    document.getElementById("repo-save-only").style.display =
      githubConnected ? "none" : "";
    var pickerField = document.getElementById("repo-picker-field");
    var picker = document.getElementById("repo-picker");
    picker.innerHTML = '<option value="">Choose a repository…</option>';
    pickerField.style.display = "none";
    openModal("repo-modal");
    if(githubConnected){
      var client = ghClient();
      if(client){
        pickerField.style.display = "";
        picker.innerHTML = '<option value="">Loading your repositories…</option>';
        client.listRepos().then(function(result){
          if(!repoProject || repoProject.id !== p.id) return;
          picker.innerHTML = '<option value="">Choose a repository…</option>' +
            result.repos.map(function(r){
              return '<option value="' + esc(r.fullName) + '">' +
                esc(r.fullName) + (r.privateRepo ? " (private)" : "") +
                '</option>';
            }).join("");
          if(p.repo) picker.value = p.repo;
          if(result.capped){
            document.getElementById("repo-note").textContent =
              "Showing your 100 most recently updated repositories. " +
              "For any other repository, type owner/name below.";
          }
        }, function(err){
          pickerField.style.display = "none";
          document.getElementById("repo-error").innerHTML =
            '<div class="notice amber">' + warnIcon + '<div>' +
            esc(err && err.message ? err.message :
              "Your repositories could not be loaded. Type owner/name instead.") +
            '</div></div>';
          refreshGithubState(); renderGitHub();
        });
      }
    }
    setTimeout(function(){ var i=document.getElementById("repo-input"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 50);
  }
  document.getElementById("repo-picker").addEventListener("change", function(){
    if(this.value) document.getElementById("repo-input").value = this.value;
  });
  function repoDone(p, back, message){
    resetFilesFor(p);
    syncWorkspace();
    closeModals(); renderLaunch(); renderProjects(""); renderInsights(); renderAccount(); renderOnboarding(); renderGitHub();
    toast(message);
    if(back === "preview") openPreview(p);
    else if(back === "launch") openLaunch();
    else if(back === "drawer") openDrawer(p);
    else if(back === "account") go("account");
  }
  function readRepoInput(){
    var raw = document.getElementById("repo-input").value;
    var clean = window.DevDeckGitHub
      ? DevDeckGitHub.normalizeRepo(raw) : "";
    if(!clean){
      toast("Enter the repository as owner/name, for example owner/repository-name.");
      document.getElementById("repo-input").focus();
      return "";
    }
    return clean;
  }
  document.getElementById("repo-save-only").addEventListener("click", function(){
    if(!repoProject) return;
    var val = readRepoInput();
    if(!val) return;
    var p = repoProject, back = repoReturn;
    p.repo = val;
    p.repoVerified = false;
    delete p.repoBranch; delete p.repoPrivate; delete p.repoUrl;
    delete p.repoCanPush; delete p.repoLatestRelease;
    delete p.repoLatestChecked;
    repoDone(p, back,
      "Repository name saved: " + p.name + " points at " + val +
      ". It has not been checked on GitHub yet — connect GitHub to verify it before launching.");
  });
  document.getElementById("repo-save").addEventListener("click", function(){
    if(!repoProject) return;
    refreshGithubState();
    if(!githubConnected){
      closeModals();
      openGitHub(repoReturn);
      return;
    }
    var val = readRepoInput();
    if(!val) return;
    var p = repoProject, back = repoReturn, btn = this;
    btn.disabled = true;
    btn.innerHTML = '<span class="spin"></span> Checking on GitHub…';
    document.getElementById("repo-error").innerHTML = "";
    verifyRepo(val).then(function(info){
      btn.disabled = false; btn.textContent = "Verify and link";
      applyRepoInfo(p, info);
      repoDone(p, back,
        "Repository linked and verified: " + info.fullName + " (" +
        (info.privateRepo ? "private" : "public") +
        ", default branch " + (info.defaultBranch || "not set") +
        (info.latestRelease
          ? ", latest release " + info.latestRelease.tag
          : ", no releases yet") + ")." +
        (info.canPush ? "" :
          " Note: your GitHub account cannot publish to this repository."));
    }, function(err){
      btn.disabled = false; btn.textContent = "Verify and link";
      document.getElementById("repo-error").innerHTML =
        '<div class="notice amber">' + warnIcon + '<div><b>Not linked.</b> ' +
        esc(err && err.message ? err.message :
          "That repository could not be verified on GitHub.") +
        '</div></div>';
      refreshGithubState(); renderGitHub();
    });
  });
  document.getElementById("repo-create-btn").addEventListener("click", function(){
    if(!repoProject) return;
    refreshGithubState();
    if(!githubConnected){
      closeModals();
      openGitHub(repoReturn);
      return;
    }
    var name = document.getElementById("repo-create-name").value.trim();
    var desc = document.getElementById("repo-create-desc").value.trim();
    if(!window.DevDeckGitHub || !DevDeckGitHub.isValidRepoName(name)){
      document.getElementById("repo-error").innerHTML =
        '<div class="notice amber">' + warnIcon +
        '<div><b>Check the name.</b> Use letters, numbers, dots, dashes or underscores, for example my-product.</div></div>';
      document.getElementById("repo-create-name").focus();
      return;
    }
    var client = ghClient();
    if(!client){ toast("GitHub is unavailable right now. Please try again in a moment."); return; }
    var p = repoProject, back = repoReturn, btn = this;
    btn.disabled = true;
    btn.innerHTML = '<span class="spin"></span> Creating on GitHub…';
    document.getElementById("repo-error").innerHTML = "";
    client.createRepo({
      name: name, description: desc, privateRepo: repoCreatePrivate
    }).then(function(created){
      btn.innerHTML = '<span class="spin"></span> Verifying…';
      /* Link only what GitHub confirms: verify the new
         repository back before recording it on the product. */
      return verifyRepo(created.fullName).then(function(info){
        btn.disabled = false; btn.textContent = "Create repository";
        applyRepoInfo(p, info);
        filesNotice = {
          projectId: p.id,
          ok: true,
          html: "<b>Repository created and verified:</b> " +
            '<span class="mono">' + esc(info.fullName) + "</span> (" +
            (info.privateRepo ? "private" : "public") +
            ", default branch " + esc(info.defaultBranch || "main") + "). " +
            "Upload or edit its files right here in DevDeck." +
            githubLinkHTML(info.htmlUrl, "View repository on GitHub")
        };
        resetFilesFor(p);
        repoDone(p, back,
          "Repository created and verified: " + info.fullName + " (" +
          (info.privateRepo ? "private" : "public") +
          "). It is now linked to " + p.name + ".");
      });
    }).catch(function(err){
      btn.disabled = false; btn.textContent = "Create repository";
      document.getElementById("repo-error").innerHTML =
        '<div class="notice amber">' + warnIcon + '<div><b>Not created.</b> ' +
        esc(err && err.message ? err.message :
          "The repository could not be created on GitHub.") +
        '</div></div>';
      refreshGithubState(); renderGitHub();
    });
  });
  function repoAreaHTML(p){
    if(p.repo){
      return '<div class="notice gray">' + svgIcon('<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>',18) +
        '<div style="flex:1;min-width:0"><b>GitHub repository</b><br><span class="mono" style="overflow-wrap:anywhere">'+esc(p.repo)+'</span>' +
        '<br>'+esc(repoStatusText(p))+'</div>' +
        '<button type="button" class="btn small" data-repo-change>Change</button></div>';
    }
    return '<div class="notice amber">' + warnIcon +
      '<div style="flex:1;min-width:0"><b>No repository linked yet</b><br>Connect GitHub and link ' + esc(p.name) + '\'s real repository so launches publish to the right place.</div>' +
      '<button type="button" class="btn small primary" data-repo-link>Link repository</button></div>';
  }
  function wireRepoArea(container, p, returnTo){
    container.querySelectorAll("[data-repo-link],[data-repo-change]").forEach(function(b){
      b.addEventListener("click", function(){ closeModals(); closeDrawer(); openRepo(p, returnTo); });
    });
  }

  /* ---------- Drawer ---------- */
  var drawer = document.getElementById("drawer"), scrim = document.getElementById("scrim");
  var drawerProject = null;
  function openDrawer(p){
    drawerProject = p;
    var t = TONES[p.tone % TONES.length];
    var logo = document.getElementById("d-logo");
    logo.textContent = p.initial;
    logo.style.background = t.fg;
    document.getElementById("d-name").textContent = p.name;
    document.getElementById("d-desc").textContent = p.desc;
    document.getElementById("d-version").textContent = p.version;
    document.getElementById("d-platform").textContent = p.platform;
    document.getElementById("d-status").innerHTML = isLive(p)
      ? '<span class="status live"><span class="dot"></span>Live</span>'
      : '<span class="status pending"><span class="dot"></span>Draft — not launched yet</span>';
    document.getElementById("d-download").textContent = isLive(p)
      ? "Live — resolves to latest APK" : "Not launched yet";
    document.getElementById("d-releases").textContent = p.releases.length +
      (p.releases.length === 1 ? " release" : " releases") + " · latest " + p.version;
    document.getElementById("d-feedback").textContent = feedbackOf(p).length
      ? feedbackOf(p).length + " received · " + feedbackOf(p).filter(function(f){ return f.status === "New"; }).length + " new"
      : "No feedback yet";
    document.getElementById("d-activity").textContent = p.activity;
    var links = "";
    if(p.liveUrl){
      links += '<div class="linkrow"><span>Live site</span><span class="val mono"><a href="'+esc(p.liveUrl)+'" target="_blank" rel="noopener">'+esc(p.liveUrl.replace(/^https?:\/\//,""))+' ↗</a></span></div>';
    } else {
      links += '<div class="linkrow"><span>Live site</span><span class="val">' + (isLive(p) ? "Live on the web" : "Not live yet") + '</span></div>';
    }
    links += '<div class="linkrow"><span>Download</span><span class="val">' + (isLive(p) ? "Latest APK, auto-resolved" : "Not launched yet") + '</span></div>';
    links += '<div class="linkrow"><span>Privacy page</span><span class="val">' + (p.checks.privacy ? "Live" : "Pending") + '</span></div>';
    links += '<div class="linkrow"><span>Onboarding</span><span class="val">' + (p.checks.onboard ? "Checklist on site" : "Pending") + '</span></div>';
    var dRepo = document.getElementById("d-repo-area");
    dRepo.innerHTML = repoAreaHTML(p);
    wireRepoArea(dRepo, p, "drawer");
    document.getElementById("d-links").innerHTML = links;
    document.getElementById("d-check").innerHTML = CHECK_ITEMS.map(function(c){
      var done = !!p.checks[c.id];
      return '<div class="linkrow"><span>'+esc(c.t)+'</span>' +
        '<span class="val">'+(done
          ? '<span class="status live"><span class="dot"></span>Done</span>'
          : '<span class="status pending"><span class="dot"></span>Pending</span>')+'</span></div>';
    }).join("");
    drawer.classList.add("on"); scrim.classList.add("on");
  }
  function closeDrawer(){ drawer.classList.remove("on"); scrim.classList.remove("on"); }
  scrim.addEventListener("click", closeDrawer);
  document.getElementById("drawer-close").addEventListener("click", closeDrawer);
  document.getElementById("d-close2").addEventListener("click", closeDrawer);
  document.getElementById("d-launch").addEventListener("click", function(){
    if(drawerProject) selectLaunch(drawerProject.id);
    closeDrawer(); go("launch");
  });
  document.getElementById("d-preview").addEventListener("click", function(){
    if(drawerProject){ var p = drawerProject; closeDrawer(); openPreview(p); }
  });
  document.getElementById("d-test").addEventListener("click", function(){
    if(drawerProject){ var p = drawerProject; closeDrawer(); openTest(p); }
  });
  document.getElementById("d-edit").addEventListener("click", function(){
    if(drawerProject){ var p = drawerProject; closeDrawer(); openEditProject(p); }
  });
  document.getElementById("d-delete").addEventListener("click", function(){
    if(drawerProject) confirmDeleteProject(drawerProject);
  });

  /* ---------- Launch center ---------- */
  function launchProject(){
    if(!projects.length) return null;
    return projects.filter(function(p){ return p.id === launchId; })[0] || projects[0];
  }
  function renderTabs(){
    /* One selected product, shared by the Launch and GitHub tabs:
       Launch publishes it, GitHub shows its repository and files. */
    ["launch-tabs","github-tabs"].forEach(function(wrapId){
      var wrap = document.getElementById(wrapId);
      if(!wrap) return;
      wrap.innerHTML = "";
      projects.forEach(function(p){
        var c = document.createElement("button");
        c.className = "chip" + (p.id === launchId ? " active" : "");
        c.setAttribute("role", "tab");
        c.setAttribute("aria-selected", p.id === launchId ? "true" : "false");
        c.innerHTML = '<span class="cdot"></span>' + esc(p.name);
        c.addEventListener("click", function(){ selectLaunch(p.id); });
        wrap.appendChild(c);
      });
    });
    var np = document.getElementById("github-noproject");
    if(np) np.style.display = projects.length ? "none" : "";
  }
  function renderLaunch(){
    persist();
    var p = launchProject();
    document.getElementById("launch-empty").style.display = p ? "none" : "";
    document.getElementById("launch-main").style.display = p ? "" : "none";
    if(!p){
      document.getElementById("launch-tabs").innerHTML = "";
      document.getElementById("github-tabs").innerHTML = "";
      document.getElementById("launch-gh-status").innerHTML = "";
      document.getElementById("repo-panel").innerHTML = "";
      document.getElementById("hosting-panel").innerHTML = "";
      document.getElementById("files-panel").innerHTML = "";
      document.getElementById("checklist").innerHTML = "";
      document.getElementById("releases").innerHTML = "";
      document.getElementById("lh-title").textContent = "";
      document.getElementById("lh-sub").textContent = "";
      document.getElementById("lh-meta").innerHTML = "";
      return;
    }
    document.getElementById("check-title").textContent = p.name + " — launch checklist";
    var prog = checkProgress(p);
    var pend = pendingItems(p);
    document.getElementById("lh-title").textContent = "Launch " + p.name;
    document.getElementById("lh-sub").textContent = pend.length
      ? "Ready when you are — " + pend.length + " checklist item" + (pend.length > 1 ? "s are" : " is") + " still pending: " + pend.map(function(c){ return c.t.toLowerCase(); }).join(", ") + "."
      : "Every checklist item is done. Ready when you are.";
    document.getElementById("lh-meta").innerHTML =
      (isLive(p) ? '<span class="pill green">● Live</span>' : '<span class="pill amber">Draft</span>') +
      '<span class="pill gray"><span class="mono">'+esc(p.version)+'</span></span>' +
      '<span class="pill '+(pend.length ? "amber" : "green")+'">Checklist '+prog.done+'/'+prog.total+'</span>' +
      '<span class="pill '+(p.repo ? "gray" : "amber")+'">' + (p.repo ? '<span class="mono">'+esc(p.repo)+'</span>' : 'No repository linked') + '</span>';
    document.getElementById("launch-btn").setAttribute("aria-label", "Launch " + p.name);
    refreshGithubState();
    var ls = document.getElementById("launch-gh-status");
    if(ls){
      var lsText, lsBtn, lsAct;
      if(!githubConnected){
        lsText = "<b>" + (githubNeedsReconnect() ? "Reconnect GitHub" : "Connect GitHub") +
          " to launch.</b> Launching publishes a real release" +
          (p.repo ? ' to <span class="mono">' + esc(p.repo) + "</span>" : "") +
          " — connect in the GitHub tab, then launch from here.";
        lsBtn = githubNeedsReconnect() ? "Reconnect GitHub" : "Connect GitHub";
        lsAct = "connect";
      } else if(!p.repo){
        lsText = "<b>No repository linked yet.</b> Create or link a repository for " +
          esc(p.name) + " in the GitHub tab — launching then publishes a real release there.";
        lsBtn = "Open GitHub tab"; lsAct = "github";
      } else {
        lsText = "<b>Publishing to GitHub:</b> launching " + esc(p.name) +
          ' publishes a real release to <span class="mono">' + esc(p.repo) +
          "</span>. Repository and files are managed in the GitHub tab.";
        lsBtn = "Open GitHub tab"; lsAct = "github";
      }
      ls.innerHTML = '<div class="repo-row"><span class="gh-ic" style="width:42px;height:42px">' + GH_ICON + "</span>" +
        '<div style="flex:1;min-width:200px"><div class="rs">' + lsText + "</div></div>" +
        '<button type="button" class="btn" id="launch-gh-btn">' + lsBtn + "</button></div>";
      document.getElementById("launch-gh-btn").addEventListener("click", function(){
        if(lsAct === "connect") openGitHub("launch");
        else go("github");
      });
    }
    var rp = document.getElementById("repo-panel");
    rp.innerHTML = '<div class="repo-row"><span class="gh-ic" style="width:42px;height:42px">'+GH_ICON+'</span>' +
      '<div style="flex:1;min-width:200px"><div class="rt">' + esc(p.name) + ' repository</div>' +
      '<div class="rs">' + (p.repo
        ? '<span class="mono">'+esc(p.repo)+'</span> — ' + esc(repoStatusText(p)) +
          (githubConnected
            ? ' Launching ' + esc(p.name) + ' publishes a real release there.'
            : ' Connect GitHub to publish releases there.')
        : 'No repository linked yet — connect GitHub and link one so launching ' + esc(p.name) + ' publishes to the right repository.') + '</div></div>' +
      '<button type="button" class="btn '+(p.repo ? "" : "primary")+'" id="repo-panel-btn">'+(p.repo ? "Change repository" : "Link repository")+'</button></div>';
    document.getElementById("repo-panel-btn").addEventListener("click", function(){ openRepo(p, null); });
    document.getElementById("check-count").textContent = prog.done + " of " + prog.total + " done";
    document.getElementById("check-bar").style.width = Math.round(prog.done / prog.total * 100) + "%";
    var list = document.getElementById("checklist");
    list.innerHTML = "";
    CHECK_ITEMS.forEach(function(c){
      var done = !!p.checks[c.id];
      var row = document.createElement("button");
      row.className = "checkrow" + (done ? " done" : "");
      row.type = "button";
      row.setAttribute("aria-pressed", done ? "true" : "false");
      row.innerHTML = '<span class="box"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 12.5 5 5 10-11"/></svg></span>' +
        '<span><span class="ct">'+esc(c.t)+'</span><span class="cs">'+esc(c.s)+'</span></span>' +
        '<span class="st">'+(done
          ? '<span class="status live"><span class="dot"></span>Done</span>'
          : '<span class="status pending"><span class="dot"></span>Pending</span>')+'</span>';
      row.addEventListener("click", function(){
        p.checks[c.id] = p.checks[c.id] ? 0 : 1;
        renderLaunch(); renderProjects(""); renderInsights(); renderOnboarding();
        toast(p.checks[c.id] ? c.t + " marked done for " + p.name + "." : c.t + " reopened for " + p.name + ".");
      });
      list.appendChild(row);
    });
    document.getElementById("releases").innerHTML = p.releases.length ? p.releases.map(function(r){
      return '<div class="relcard"><span class="relver">'+esc(r.v)+'</span>' +
        '<div class="note">'+esc(r.note)+(r.repo ? '<br><span class="mono" style="color:var(--faint)">Repository: '+esc(r.repo)+'</span>' : '')+
        (r.url && /^https:\/\/github\.com\//.test(r.url)
          ? '<br><a href="'+esc(r.url)+'" target="_blank" rel="noopener noreferrer">View release on GitHub ↗</a>' : '')+
        (r.assetName ? '<br><span style="color:var(--faint)">File: '+esc(r.assetName)+'</span>' : '')+
        '</div>' +
        '<span class="st status '+(r.state === "Live" ? "live" : "")+'"><span class="dot"></span>'+esc(r.state)+'</span></div>';
    }).join("") : '<div class="empty"><div class="big">No releases yet</div><p>Draft your first release, then launch it from here.</p></div>';
    renderHosting(p);
    renderFiles(p);
    renderFeedback(p);
  }

  /* ---------- Website hosting (GitHub Pages) ----------
     For the selected product's linked repository. Hosting is
     turned on or off only after the user confirms in DevDeck;
     status and the live link are whatever GitHub reports, and
     the site is only called Live once GitHub says it is built.
     DevDeck finds index.html itself (root first, then docs/) so
     the user never makes a technical folder choice, and it
     never changes a repository's visibility. */
  var hostingState = { projectId:null, repo:null, info:null,
                       loading:false, busy:false, error:"",
                       loadedKey:"", notice:null };
  var hostingToken = 0;
  function hostingKey(p){
    return p.id + "|" + (p.repo || "") + "|" +
      (githubConnected ? "connected" : "off");
  }
  function expectedHostingUrl(p){
    var parts = String(p.repo || "").split("/");
    if(parts.length !== 2) return "";
    var owner = parts[0], name = parts[1];
    if(name.toLowerCase() === (owner + ".github.io").toLowerCase())
      return "https://" + owner + ".github.io/";
    return "https://" + owner + ".github.io/" + name + "/";
  }
  function hostingClient(){
    var client = ghClient();
    if(!client || !client.getPages || !client.enablePages ||
       !client.disablePages || !client.detectWebsiteRoot) return null;
    return client;
  }
  function hostingNoticeHTML(p){
    var n = hostingState.notice;
    if(!n || n.projectId !== p.id) return "";
    return '<div class="notice ' + (n.ok ? "green" : "amber") + '">' +
      svgIcon(n.ok
        ? '<path d="m4.5 12.5 5 5 10-11"/>'
        : '<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 10v4M12 17.5h.01"/>', 18) +
      '<div style="flex:1;min-width:0">' + n.html + '</div>' +
      '<button type="button" class="btn small" id="hosting-notice-close">Dismiss</button></div>';
  }
  function setHostingNotice(p, ok, html){
    hostingState.notice = { projectId:p.id, ok:!!ok, html:html };
  }
  /* Once GitHub confirms the site is built, its address becomes
     the project's live link so Preview and Launch use it too. */
  function saveHostingLiveUrl(p, info){
    if(info && info.enabled && info.live && info.url &&
       p.liveUrl !== info.url){
      p.liveUrl = info.url;
      persist();
    }
  }
  function loadHosting(p, force){
    var client = hostingClient();
    if(!client) return;
    var key = hostingKey(p);
    if(!force && (hostingState.loadedKey === key ||
                  hostingState.loading)) return;
    var token = ++hostingToken;
    hostingState.loading = true;
    hostingState.error = "";
    client.getPages(p.repo).then(function(info){
      if(token !== hostingToken) return;
      hostingState.loading = false;
      hostingState.info = info;
      hostingState.loadedKey = key;
      saveHostingLiveUrl(p, info);
      if(launchProject() && launchProject().id === p.id)
        renderHosting(p);
    }, function(err){
      if(token !== hostingToken) return;
      hostingState.loading = false;
      hostingState.info = null;
      hostingState.loadedKey = key;
      hostingState.error = err && err.message ? err.message
        : "The hosting status could not be checked on GitHub.";
      refreshGithubState();
      if(launchProject() && launchProject().id === p.id)
        renderHosting(p);
    });
  }
  function renderHosting(p){
    var panel = document.getElementById("hosting-panel");
    if(!panel) return;
    if(hostingState.projectId !== p.id ||
       hostingState.repo !== (p.repo || null)){
      hostingState = { projectId:p.id, repo:p.repo || null,
        info:null, loading:false, busy:false, error:"",
        loadedKey:"", notice:hostingState.notice &&
          hostingState.notice.projectId === p.id
          ? hostingState.notice : null };
    }
    refreshGithubState();
    var head = '<div class="files-head"><h3>Website hosting</h3>' +
      '<span class="sub">Put ' + esc(p.name) +
      '\'s website live on the internet, free, from its linked ' +
      'repository — no need to open GitHub. Static websites only ' +
      '(HTML, CSS and JavaScript); a server backend does not run ' +
      'on this hosting. Editing and saving files here updates ' +
      'the live website.</span></div>';
    function finish(body){
      panel.innerHTML = head + '<div class="hosting-body">' +
        hostingNoticeHTML(p) + body + '</div>';
      var close = document.getElementById("hosting-notice-close");
      if(close) close.addEventListener("click", function(){
        hostingState.notice = null;
        renderHosting(p);
      });
    }
    if(!p.repo){
      finish('<div class="notice amber">' + warnIcon +
        '<div style="flex:1;min-width:0"><b>No repository linked yet.</b> ' +
        'Link a repository for ' + esc(p.name) +
        ' first — hosting publishes that repository as a website.</div>' +
        '<button type="button" class="btn small primary" id="hosting-repo-btn">' +
        'Create or link repository</button></div>');
      document.getElementById("hosting-repo-btn")
        .addEventListener("click", function(){ openRepo(p, null); });
      return;
    }
    if(!githubConnected){
      finish('<div class="notice amber">' + warnIcon +
        '<div style="flex:1;min-width:0"><b>' +
        (githubNeedsReconnect() ? "Reconnect GitHub" : "Connect GitHub") +
        ' to use website hosting.</b> Checking or changing hosting for ' +
        '<span class="mono">' + esc(p.repo) +
        '</span> needs your GitHub connection in this session.</div>' +
        '<button type="button" class="btn small primary" id="hosting-connect-btn">' +
        (githubNeedsReconnect() ? "Reconnect GitHub" : "Connect GitHub") +
        '</button></div>');
      document.getElementById("hosting-connect-btn")
        .addEventListener("click", function(){ openGitHub(null); });
      return;
    }
    if(!p.repoVerified){
      finish('<div class="notice amber">' + warnIcon +
        '<div style="flex:1;min-width:0"><b>Repository not verified yet.</b> ' +
        '<span class="mono">' + esc(p.repo) + '</span> is only a saved name. ' +
        'Verify it on GitHub first, so hosting is turned on for the ' +
        'right repository.</div>' +
        '<button type="button" class="btn small primary" id="hosting-verify-btn">' +
        'Verify repository</button></div>');
      document.getElementById("hosting-verify-btn")
        .addEventListener("click", function(){ openRepo(p, null); });
      return;
    }
    if(!hostingClient()){
      finish('<div class="notice amber">' + warnIcon +
        '<div><b>Website hosting is unavailable right now.</b> ' +
        'Refresh DevDeck and try again.</div></div>');
      return;
    }
    var busy = hostingState.busy;
    if(hostingState.loading && !hostingState.info){
      finish('<p class="hosting-meta"><span class="spin"></span> ' +
        'Checking hosting on GitHub…</p>');
      loadHosting(p, false);
      return;
    }
    if(hostingState.error){
      finish('<div class="notice amber">' + warnIcon +
        '<div style="flex:1;min-width:0"><b>Hosting status not checked.</b> ' +
        esc(hostingState.error) + '</div>' +
        '<button type="button" class="btn small" id="hosting-retry-btn">' +
        'Try again</button></div>');
      document.getElementById("hosting-retry-btn")
        .addEventListener("click", function(){
          hostingState.loadedKey = "";
          hostingState.error = "";
          loadHosting(p, true);
          renderHosting(p);
        });
      return;
    }
    var info = hostingState.info;
    if(!info){
      finish('<p class="hosting-meta"><span class="spin"></span> ' +
        'Checking hosting on GitHub…</p>');
      loadHosting(p, false);
      return;
    }
    if(info.enabled){
      var statusPill = info.live
        ? '<span class="pill green">Live</span>'
        : (info.status === "errored"
          ? '<span class="pill red">Build error</span>'
          : '<span class="pill amber">Building</span>');
      var url = info.url || expectedHostingUrl(p);
      finish(
        '<p class="hosting-meta">' + statusPill + ' ' +
        (info.live
          ? 'Your website is live.'
          : (info.status === "errored"
            ? 'GitHub could not build the website. Check the ' +
              'index.html file, save a fix, then refresh the status.'
            : 'GitHub is building your website. This usually ' +
              'takes a minute — refresh the status to check.')) +
        (info.sourcePath
          ? ' Publishing from ' +
            (info.sourcePath === "/docs"
              ? 'the <span class="mono">docs</span> folder'
              : 'the repository root') +
            (info.sourceBranch
              ? ' of branch <span class="mono">' +
                esc(info.sourceBranch) + '</span>' : '') + '.'
          : '') + '</p>' +
        (url
          ? '<p class="hosting-url"><a href="' + esc(url) +
            '" target="_blank" rel="noopener noreferrer">' +
            esc(url.replace(/^https?:\/\//, "")) + '</a></p>'
          : '') +
        '<div class="hosting-actions">' +
        (url
          ? '<a class="btn primary" style="display:inline-flex;align-items:center" href="' +
            esc(url) + '" target="_blank" rel="noopener noreferrer">' +
            'Open live site ↗</a>' : '') +
        '<button type="button" class="btn" id="hosting-refresh-btn"' +
          (busy ? " disabled" : "") + '>Refresh status</button>' +
        '<button type="button" class="btn" id="hosting-disable-btn"' +
          (busy ? " disabled" : "") +
          ' style="color:var(--red);border-color:var(--red)">' +
          (busy ? "Working…" : "Disable hosting") + '</button>' +
        '</div>');
      document.getElementById("hosting-refresh-btn")
        .addEventListener("click", function(){
          hostingState.loadedKey = "";
          loadHosting(p, true);
          renderHosting(p);
        });
      document.getElementById("hosting-disable-btn")
        .addEventListener("click", function(){ disableHosting(p); });
      return;
    }
    /* Hosting is off. */
    if(p.repoPrivate){
      finish('<div class="notice amber">' + warnIcon +
        '<div><b>Free website hosting needs a public repository.</b> ' +
        '<span class="mono">' + esc(p.repo) + '</span> is private, so ' +
        'hosting cannot be turned on for free. DevDeck never changes ' +
        'a repository\'s visibility for you — if you want hosting, ' +
        'make the repository public on GitHub yourself, then come ' +
        'back and refresh.</div></div>' +
        '<div class="hosting-actions">' +
        '<button type="button" class="btn" id="hosting-refresh-btn"' +
          (busy ? " disabled" : "") + '>Refresh status</button></div>');
      document.getElementById("hosting-refresh-btn")
        .addEventListener("click", function(){
          hostingState.loadedKey = "";
          verifyRepo(p.repo).then(function(fresh){
            applyRepoInfo(p, fresh); persist();
            loadHosting(p, true); renderHosting(p);
          }, function(){ loadHosting(p, true); renderHosting(p); });
        });
      return;
    }
    finish(
      '<p class="hosting-meta">Hosting is off. Turn it on and ' +
      esc(p.name) + '\'s website will be public at ' +
      '<span class="mono">' +
      esc(expectedHostingUrl(p).replace(/^https?:\/\//, "")) +
      '</span>. DevDeck finds your index.html itself — in the ' +
      'repository root or the docs folder.</p>' +
      '<div class="hosting-actions">' +
      '<button type="button" class="btn primary" id="hosting-enable-btn"' +
        (busy ? " disabled" : "") + '>' +
        (busy ? "Working…" : "Enable hosting") + '</button>' +
      '<button type="button" class="btn" id="hosting-refresh-btn"' +
        (busy ? " disabled" : "") + '>Refresh status</button>' +
      '</div>');
    document.getElementById("hosting-enable-btn")
      .addEventListener("click", function(){ enableHosting(p); });
    document.getElementById("hosting-refresh-btn")
      .addEventListener("click", function(){
        hostingState.loadedKey = "";
        loadHosting(p, true);
        renderHosting(p);
      });
  }
  function enableHosting(p){
    var client = hostingClient();
    if(!client || hostingState.busy) return;
    hostingState.busy = true;
    hostingState.notice = null;
    renderHosting(p);
    /* Re-verify first: visibility and the default branch may
       have changed since the repository was linked. */
    verifyRepo(p.repo).then(function(info){
      applyRepoInfo(p, info);
      persist();
      if(info.privateRepo){
        hostingState.busy = false;
        setHostingNotice(p, false,
          '<b>Hosting was not turned on.</b> Free website hosting ' +
          'needs a public repository, and <span class="mono">' +
          esc(p.repo) + '</span> is private. DevDeck never changes ' +
          'a repository\'s visibility for you.');
        renderHosting(p);
        return null;
      }
      return client.detectWebsiteRoot(p.repo, info.defaultBranch)
        .then(function(found){
          if(!found.path){
            hostingState.busy = false;
            setHostingNotice(p, false,
              '<b>No index.html found.</b> DevDeck checked the ' +
              'repository root and the docs folder of ' +
              '<span class="mono">' + esc(p.repo) + '</span> and ' +
              'found no index.html in either, so hosting was not ' +
              'enabled. Add an index.html file first — Files ' +
              'below can create one — then try again.');
            renderHosting(p);
            return null;
          }
          var where = found.path === "/docs"
            ? "the docs folder" : "the repository root";
          var bothNote = (found.root && found.docs)
            ? " index.html was found in both the root and the " +
              "docs folder, so the repository root will be used."
            : "";
          return askConfirm("Enable website hosting?",
            "Your website will be public at " +
            expectedHostingUrl(p).replace(/^https?:\/\//, "") +
            " — anyone with the link can open it. It will publish " +
            "index.html from " + where + " of " + p.repo +
            " (branch " + (info.defaultBranch || "main") + ")." +
            bothNote + " Static websites only. You can turn " +
            "hosting off again here anytime.",
            "Enable hosting", true).then(function(yes){
            if(!yes){
              hostingState.busy = false;
              renderHosting(p);
              return null;
            }
            return client.enablePages(p.repo, info.defaultBranch,
              found.path).then(function(pages){
              hostingState.busy = false;
              hostingState.info = pages;
              hostingState.loadedKey = hostingKey(p);
              hostingState.error = "";
              saveHostingLiveUrl(p, pages);
              setHostingNotice(p, true, pages.live
                ? '<b>Website hosting is on and your site is live.</b>'
                : '<b>Website hosting is on.</b> GitHub is ' +
                  'building your website — refresh the status ' +
                  'in a minute to see it live.');
              renderHosting(p);
              toast("Website hosting turned on for " + p.name + ".");
            });
          });
        });
    }).catch(function(err){
      hostingState.busy = false;
      setHostingNotice(p, false,
        '<b>Hosting was not turned on.</b> ' +
        esc(err && err.message ? err.message
          : "GitHub could not turn on hosting. Please try again."));
      refreshGithubState();
      renderHosting(p);
    });
  }
  function disableHosting(p){
    var client = hostingClient();
    if(!client || hostingState.busy) return;
    var info = hostingState.info || {};
    var url = info.url || expectedHostingUrl(p);
    var clearsLive = !!(p.liveUrl && url && p.liveUrl === url);
    askConfirm("Disable website hosting?",
      "The website at " + url.replace(/^https?:\/\//, "") +
      " will stop being public. Your repository and files stay " +
      "exactly as they are, and you can turn hosting on again " +
      "here anytime." +
      (clearsLive
        ? " This project's saved live link is that address, so " +
          "it will be cleared too."
        : ""),
      "Disable hosting", false).then(function(yes){
      if(!yes) return;
      hostingState.busy = true;
      hostingState.notice = null;
      renderHosting(p);
      client.disablePages(p.repo).then(function(){
        /* Re-check instead of assuming it is off. */
        return client.getPages(p.repo);
      }).then(function(after){
        hostingState.busy = false;
        hostingState.info = after;
        hostingState.loadedKey = hostingKey(p);
        hostingState.error = "";
        if(after.enabled){
          setHostingNotice(p, false,
            '<b>Hosting still shows as on.</b> GitHub has not ' +
            'confirmed it is off yet — refresh the status in a ' +
            'moment.');
        } else {
          if(clearsLive){ delete p.liveUrl; persist(); }
          setHostingNotice(p, true,
            '<b>Website hosting is off.</b> The website is no ' +
            'longer public. Your repository and files are ' +
            'untouched.');
          toast("Website hosting turned off for " + p.name + ".");
        }
        renderHosting(p);
      }).catch(function(err){
        hostingState.busy = false;
        setHostingNotice(p, false,
          '<b>Hosting was not turned off.</b> ' +
          esc(err && err.message ? err.message
            : "GitHub could not turn off hosting. Please try again."));
        refreshGithubState();
        renderHosting(p);
      });
    });
  }

  /* ---------- Files: upload, edit, verify inside DevDeck ----------
     Works on the selected product's linked + verified repository
     through the same session-only GitHub connection as Launch.
     Every change is a real commit on GitHub; DevDeck reports it
     only after GitHub confirms, with a link to check it there. */
  var MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
  var MAX_EDIT_BYTES = 1024 * 1024;
  var TEXT_EXT = ("txt md markdown json js mjs cjs ts tsx jsx css scss html htm xml svg " +
    "yml yaml toml ini cfg conf env sh bash zsh py rb php java c h cpp hpp cs go rs " +
    "kt swift sql csv tsv log gitignore gitattributes editorconfig properties gradle " +
    "lock example sample").split(" ");
  var filesState = { projectId:null, repo:null, path:"", items:null,
                     loading:false, error:"", search:"", loadedKey:"" };
  var filesNotice = null; /* {projectId, ok, html} */
  var uploadItems = [];   /* {name, status, detail, url} */
  var filesUploading = false;
  var filesLoadToken = 0;
  var fileEdit = null;    /* {project, item, sha} */

  function githubLinkHTML(url, label){
    if(!url || !/^https:\/\/github\.com\//.test(url)) return "";
    return ' <a href="' + esc(url) + '" target="_blank" ' +
      'rel="noopener noreferrer">' + esc(label) + ' ↗</a>';
  }
  function resetFilesFor(p){
    if(filesState.projectId !== p.id || filesState.repo !== (p.repo || null)){
      filesState = { projectId:p.id, repo:p.repo || null, path:"",
                     items:null, loading:false, error:"",
                     search:"", loadedKey:"" };
      uploadItems = [];
    }
  }
  function formatSize(bytes){
    if(!bytes) return "0 B";
    if(bytes < 1024) return bytes + " B";
    if(bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }
  function fileExt(name){
    var parts = String(name || "").toLowerCase().split(".");
    return parts.length > 1 ? parts[parts.length - 1] : "";
  }
  function isEditableName(name){
    var base = String(name || "").toLowerCase();
    if(base === "dockerfile" || base === "makefile" ||
       base === "license" || base === "readme") return true;
    return TEXT_EXT.indexOf(fileExt(name)) !== -1;
  }
  function askConfirm(title, sub, yesLabel, primary){
    return new Promise(function(resolve){
      openConfirm(title, sub, yesLabel,
        function(){ resolve(true); }, !!primary,
        function(){ resolve(false); });
    });
  }
  function filesKey(p){
    return p.id + "|" + (p.repo || "") + "|" +
      (p.repoBranch || "") + "|" + filesState.path;
  }
  function loadFiles(p, force){
    var client = ghClient();
    if(!client) return;
    var key = filesKey(p);
    if(!force && (filesState.loadedKey === key || filesState.loading)) return;
    var token = ++filesLoadToken;
    filesState.loading = true;
    filesState.error = "";
    client.listContents(p.repo, filesState.path, p.repoBranch || undefined)
      .then(function(result){
        if(token !== filesLoadToken) return;
        filesState.loading = false;
        filesState.items = result.items;
        filesState.loadedKey = key;
        if(launchProject() && launchProject().id === p.id) renderFiles(p);
      }, function(err){
        if(token !== filesLoadToken) return;
        if(!filesState.path && err &&
           (err.status === 404 || err.status === 409)){
          /* An empty repository has no contents listing yet. */
          filesState.loading = false;
          filesState.items = [];
          filesState.loadedKey = key;
          if(launchProject() && launchProject().id === p.id) renderFiles(p);
          return;
        }
        filesState.loading = false;
        filesState.items = null;
        filesState.loadedKey = key;
        filesState.error = err && err.message ? err.message
          : "The file list could not be loaded from GitHub.";
        refreshGithubState(); renderGitHub();
        if(launchProject() && launchProject().id === p.id) renderFiles(p);
      });
  }
  function filesNoticeHTML(p){
    if(!filesNotice || filesNotice.projectId !== p.id) return "";
    return '<div class="files-note"><div class="notice ' +
      (filesNotice.ok ? "green" : "amber") + '">' +
      svgIcon(filesNotice.ok
        ? '<path d="m4.5 12.5 5 5 10-11"/>'
        : '<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 10v4M12 17.5h.01"/>', 18) +
      '<div style="flex:1;min-width:0">' + filesNotice.html + '</div>' +
      '<button type="button" class="btn small" id="files-notice-close">Dismiss</button>' +
      '</div></div>';
  }
  function renderFiles(p){
    var panel = document.getElementById("files-panel");
    if(!panel) return;
    resetFilesFor(p);
    refreshGithubState();
    var head = '<div class="files-head"><h3>Files</h3>' +
      '<span class="sub">' + (p.repo
        ? 'Upload, edit and check the files of <span class="mono">' + esc(p.repo) +
          '</span> right here — every change is a real commit on GitHub, verified with a link.'
        : 'Once a repository is linked, upload and edit its files right here in DevDeck — no need to open GitHub.') +
      '</span></div>';
    if(!p.repo){
      panel.innerHTML = head +
        '<div class="files-note"><div class="notice amber">' + warnIcon +
        '<div style="flex:1;min-width:0"><b>No repository yet.</b> Create a new repository for ' +
        esc(p.name) + ' from DevDeck, or link one you already have — then its files appear here.</div>' +
        '<button type="button" class="btn small primary" id="files-repo-btn">Create or link repository</button>' +
        '</div></div>';
      document.getElementById("files-repo-btn")
        .addEventListener("click", function(){ openRepo(p, null); });
      return;
    }
    if(!githubConnected){
      panel.innerHTML = head + filesNoticeHTML(p) +
        '<div class="files-note"><div class="notice amber">' + warnIcon +
        '<div style="flex:1;min-width:0"><b>' +
        (githubNeedsReconnect() ? "Reconnect GitHub" : "Connect GitHub") +
        ' to use Files.</b> Browsing, uploading and editing files in <span class="mono">' +
        esc(p.repo) + '</span> needs your GitHub connection in this session.</div>' +
        '<button type="button" class="btn small primary" id="files-connect-btn">' +
        (githubNeedsReconnect() ? "Reconnect GitHub" : "Connect GitHub") +
        '</button></div></div>';
      document.getElementById("files-connect-btn")
        .addEventListener("click", function(){ openGitHub(null); });
      wireFilesNotice(p);
      return;
    }
    if(!p.repoVerified){
      panel.innerHTML = head + filesNoticeHTML(p) +
        '<div class="files-note"><div class="notice amber">' + warnIcon +
        '<div style="flex:1;min-width:0"><b>Repository not verified yet.</b> ' +
        '<span class="mono">' + esc(p.repo) + '</span> is only a saved name. ' +
        'Verify it on GitHub first, so files go to the right repository.</div>' +
        '<button type="button" class="btn small primary" id="files-verify-btn">Verify repository</button>' +
        '</div></div>';
      document.getElementById("files-verify-btn")
        .addEventListener("click", function(){ openRepo(p, null); });
      wireFilesNotice(p);
      return;
    }
    var crumbs = '<div class="crumbs" aria-label="Folder path">' +
      '<button type="button" data-crumb="">' + esc(p.repo) + '</button>';
    if(filesState.path){
      var parts = filesState.path.split("/");
      parts.forEach(function(part, i){
        crumbs += '<span class="sep">/</span>';
        if(i === parts.length - 1){
          crumbs += '<span class="here">' + esc(part) + '</span>';
        } else {
          crumbs += '<button type="button" data-crumb="' +
            esc(parts.slice(0, i + 1).join("/")) + '">' + esc(part) + '</button>';
        }
      });
    }
    crumbs += '</div>';
    panel.innerHTML = head + filesNoticeHTML(p) +
      (p.repoCanPush === false
        ? '<div class="files-note"><div class="notice amber">' + warnIcon +
          '<div><b>Read-only for your GitHub account.</b> You can browse files, but uploading, editing and deleting need write access to this repository.</div></div></div>'
        : "") +
      '<div class="files-tools">' +
        '<span class="searchbox"><input id="files-search" type="search" ' +
          'placeholder="Search files in this folder" aria-label="Search files in this folder" value="' +
          esc(filesState.search) + '"></span>' +
        '<button type="button" class="btn small primary" id="files-upload-btn"' +
          (filesUploading || !filesState.items ? " disabled" : "") + '>Upload files</button>' +
        '<button type="button" class="btn small" id="files-new-btn"' +
          (filesUploading || !filesState.items ? " disabled" : "") + '>New file</button>' +
        '<button type="button" class="btn small" id="files-refresh-btn">Refresh</button>' +
        '<input type="file" id="files-input" multiple style="display:none" aria-label="Choose files to upload">' +
      '</div>' + crumbs +
      '<div class="dropzone" id="files-drop"><b>Drop files here to upload</b> to ' +
        (filesState.path
          ? '<span class="mono">' + esc(filesState.path) + '/</span>'
          : 'the top folder of <span class="mono">' + esc(p.repo) + '</span>') +
        ', or use Upload files. Up to ' + formatSize(MAX_UPLOAD_BYTES) +
        ' per file. If a file name already exists, DevDeck asks before overwriting.</div>' +
      '<div id="files-uploads"></div>' +
      '<div id="files-list"></div>';
    wireFilesNotice(p);
    renderUploads();
    renderFileList(p);
    document.getElementById("files-search").addEventListener("input", function(){
      filesState.search = this.value;
      renderFileList(p);
    });
    var input = document.getElementById("files-input");
    document.getElementById("files-upload-btn").addEventListener("click", function(){
      input.click();
    });
    input.addEventListener("change", function(){
      if(input.files && input.files.length) uploadFiles(p, input.files);
      input.value = "";
    });
    document.getElementById("files-new-btn").addEventListener("click", function(){
      openNewFile(p);
    });
    document.getElementById("files-refresh-btn").addEventListener("click", function(){
      filesState.loadedKey = "";
      loadFiles(p, true);
      renderFiles(p);
    });
    panel.querySelectorAll("[data-crumb]").forEach(function(b){
      b.addEventListener("click", function(){
        filesState.path = b.dataset.crumb || "";
        filesState.search = "";
        filesState.items = null;
        filesState.loadedKey = "";
        loadFiles(p, true);
        renderFiles(p);
      });
    });
    var drop = document.getElementById("files-drop");
    ["dragenter", "dragover"].forEach(function(ev){
      drop.addEventListener(ev, function(e){
        e.preventDefault(); drop.classList.add("over");
      });
    });
    ["dragleave", "drop"].forEach(function(ev){
      drop.addEventListener(ev, function(e){
        e.preventDefault(); drop.classList.remove("over");
      });
    });
    drop.addEventListener("drop", function(e){
      var files = e.dataTransfer && e.dataTransfer.files;
      if(files && files.length) uploadFiles(p, files);
    });
    loadFiles(p, false);
  }
  function wireFilesNotice(p){
    var btn = document.getElementById("files-notice-close");
    if(btn) btn.addEventListener("click", function(){
      filesNotice = null;
      renderFiles(p);
    });
  }
  function renderUploads(){
    var wrap = document.getElementById("files-uploads");
    if(!wrap) return;
    if(!uploadItems.length){ wrap.innerHTML = ""; return; }
    wrap.innerHTML = '<div class="upload-list">' + uploadItems.map(function(u){
      var pct = u.status === "done" ? 100
        : u.status === "uploading" ? 60 : 0;
      return '<div class="upload-item"><b>' + esc(u.name) + '</b> — ' +
        esc(u.detail) +
        (u.url ? githubLinkHTML(u.url, "View on GitHub") : "") +
        (u.status === "uploading" || u.status === "done"
          ? '<div class="bar"><i style="width:' + pct + '%"></i></div>' : "") +
        '</div>';
    }).join("") + '</div>';
  }
  function renderFileList(p){
    var list = document.getElementById("files-list");
    if(!list) return;
    if(filesState.loading && !filesState.items){
      list.innerHTML = '<div class="empty"><div class="big">' +
        '<span class="spin"></span> Loading files from GitHub…</div></div>';
      return;
    }
    if(filesState.error){
      list.innerHTML = '<div class="files-note"><div class="notice amber">' +
        warnIcon + '<div style="flex:1;min-width:0"><b>Files not loaded.</b> ' +
        esc(filesState.error) + '</div>' +
        '<button type="button" class="btn small" id="files-retry-btn">Try again</button>' +
        '</div></div>';
      document.getElementById("files-retry-btn").addEventListener("click", function(){
        filesState.loadedKey = "";
        loadFiles(p, true);
        renderFiles(p);
      });
      return;
    }
    var items = filesState.items || [];
    var q = filesState.search.trim().toLowerCase();
    var shown = q
      ? items.filter(function(it){ return it.name.toLowerCase().indexOf(q) !== -1; })
      : items;
    if(!items.length){
      list.innerHTML = '<div class="empty"><div class="big">This folder is empty</div>' +
        '<p>Upload files or create a new file — it will be committed to ' +
        '<span class="mono">' + esc(p.repo) + '</span> on GitHub.</p></div>';
      return;
    }
    if(!shown.length){
      list.innerHTML = '<div class="empty"><div class="big">No files match that search</div>' +
        '<p>Search looks in this folder only. Clear it to see every file here.</p></div>';
      return;
    }
    list.innerHTML = shown.map(function(it, i){
      var isDir = it.type === "dir";
      var editable = !isDir && it.type === "file" &&
        isEditableName(it.name) && it.size <= MAX_EDIT_BYTES;
      return '<div class="filerow">' +
        '<span class="fic">' + svgIcon(isDir
          ? '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>'
          : '<path d="M6 2h8l4 4v16H6Z"/><path d="M14 2v4h4"/>', 17) + '</span>' +
        '<div class="fmain">' +
          '<button type="button" class="fname" data-file-open="' + i + '">' +
            esc(it.name) + (isDir ? "/" : "") + '</button>' +
          '<div class="fmeta">' + (isDir ? "Folder"
            : esc(formatSize(it.size)) +
              (it.type !== "file" ? " · " + esc(it.type) : "") +
              (!editable && it.type === "file"
                ? (it.size > MAX_EDIT_BYTES
                    ? " · too large to edit here (over " + formatSize(MAX_EDIT_BYTES) + ")"
                    : " · not a text file, upload a new version to change it")
                : "")) + '</div>' +
        '</div>' +
        '<span class="facts">' +
          (!isDir && editable
            ? '<button type="button" class="btn small" data-file-edit="' + i + '">Edit</button>' : "") +
          (it.htmlUrl && /^https:\/\/github\.com\//.test(it.htmlUrl)
            ? '<a class="btn small" style="display:inline-flex;align-items:center" href="' +
              esc(it.htmlUrl) + '" target="_blank" rel="noopener noreferrer">GitHub ↗</a>' : "") +
          (!isDir && it.type === "file"
            ? '<button type="button" class="btn small" data-file-delete="' + i +
              '" style="color:var(--red);border-color:var(--red)">Delete</button>' : "") +
        '</span></div>';
    }).join("");
    function itemAt(btn, attr){
      return shown[Number(btn.getAttribute(attr))];
    }
    list.querySelectorAll("[data-file-open]").forEach(function(b){
      b.addEventListener("click", function(){
        var it = itemAt(b, "data-file-open");
        if(!it) return;
        if(it.type === "dir"){
          filesState.path = it.path;
          filesState.search = "";
          filesState.items = null;
          filesState.loadedKey = "";
          loadFiles(p, true);
          renderFiles(p);
        } else {
          openFile(p, it);
        }
      });
    });
    list.querySelectorAll("[data-file-edit]").forEach(function(b){
      b.addEventListener("click", function(){
        var it = itemAt(b, "data-file-edit");
        if(it) openFile(p, it);
      });
    });
    list.querySelectorAll("[data-file-delete]").forEach(function(b){
      b.addEventListener("click", function(){
        var it = itemAt(b, "data-file-delete");
        if(it) deleteRepoFile(p, it);
      });
    });
  }
  function uploadFiles(p, fileList){
    if(filesUploading) return;
    var client = ghClient();
    if(!client){ toast("GitHub is unavailable right now. Please try again in a moment."); return; }
    var files = Array.prototype.slice.call(fileList || []);
    if(!files.length) return;
    filesUploading = true;
    uploadItems = files.map(function(f){
      return { name:f.name, status:"waiting", detail:"Waiting…", url:"" };
    });
    renderFiles(p);
    var done = 0, skipped = 0, failed = 0, lastUrl = "";
    var chain = Promise.resolve();
    files.forEach(function(file, idx){
      chain = chain.then(function(){
        var slot = uploadItems[idx];
        var safeName = String(file.name || "file").split(/[\\/]/).pop();
        var path = filesState.path ? filesState.path + "/" + safeName : safeName;
        if(file.size > MAX_UPLOAD_BYTES){
          slot.status = "failed";
          slot.detail = "Too large — DevDeck uploads up to " +
            formatSize(MAX_UPLOAD_BYTES) + " per file. This file is " +
            formatSize(file.size) + ".";
          failed++;
          renderUploads();
          return null;
        }
        var existing = (filesState.items || []).filter(function(it){
          return it.type === "file" && it.name === safeName;
        })[0];
        var proceed = Promise.resolve(true);
        if(existing){
          slot.status = "waiting";
          slot.detail = "Already exists — asking you…";
          renderUploads();
          proceed = askConfirm(
            "Overwrite " + safeName + "?",
            safeName + " already exists in " +
              (filesState.path || p.repo) +
              ". Overwriting replaces it on GitHub in a new commit. " +
              "The old version stays in the repository history.",
            "Overwrite file", true);
        }
        return proceed.then(function(yes){
          if(!yes){
            slot.status = "skipped";
            slot.detail = "Skipped — existing file kept.";
            skipped++;
            renderUploads();
            return null;
          }
          slot.status = "uploading";
          slot.detail = "Uploading to GitHub…";
          renderUploads();
          return file.arrayBuffer().then(function(buf){
            return client.putFile(p.repo, path, {
              contentBase64: DevDeckGitHub.bytesToBase64(new Uint8Array(buf)),
              message: (existing ? "Update " : "Upload ") + path + " from DevDeck",
              sha: existing ? existing.sha : undefined,
              branch: p.repoBranch || undefined
            });
          }).then(function(result){
            slot.status = "done";
            slot.detail = existing ? "Updated on GitHub." : "Uploaded to GitHub.";
            slot.url = result.commitUrl || result.htmlUrl || "";
            if(slot.url) lastUrl = slot.url;
            done++;
            renderUploads();
          }, function(err){
            slot.status = "failed";
            slot.detail = "Failed — " + (err && err.message
              ? err.message : "GitHub did not accept this file.");
            failed++;
            renderUploads();
          });
        });
      });
    });
    chain.then(function(){
      filesUploading = false;
      filesNotice = {
        projectId: p.id,
        ok: failed === 0,
        html: "<b>Upload finished:</b> " + done + " uploaded" +
          (skipped ? ", " + skipped + " skipped" : "") +
          (failed ? ", " + failed + " failed (see above)" : "") +
          " in <span class=\"mono\">" + esc(p.repo) + "</span>." +
          githubLinkHTML(lastUrl, "View the commit on GitHub")
      };
      filesState.loadedKey = "";
      loadFiles(p, true);
      renderFiles(p);
      toast("Upload finished for " + p.name + ": " + done + " uploaded" +
        (failed ? ", " + failed + " failed." : "."));
    });
  }
  /* Line-number gutter + Ln/Col indicator (VS Code style) for the
     file viewer/editor and the new-file editor. Gutter font size
     and line height match the textarea exactly, and its scroll
     position follows the textarea, so numbers stay aligned on
     long files. */
  function syncEditor(areaId, gutterId, lncolId, linesId){
    var area = document.getElementById(areaId);
    var gutter = document.getElementById(gutterId);
    if(!area || !gutter) return;
    var lines = area.value.split("\n").length;
    var out = [];
    for(var i = 1; i <= lines; i++) out.push(i);
    gutter.textContent = out.join("\n");
    gutter.style.transform = "translateY(" + (-area.scrollTop) + "px)";
    var upto = area.value.slice(0, area.selectionStart || 0);
    var ln = upto.split("\n").length;
    var col = upto.length - upto.lastIndexOf("\n");
    var lncol = document.getElementById(lncolId);
    if(lncol) lncol.textContent = "Ln " + ln + ", Col " + col;
    var linesEl = document.getElementById(linesId);
    if(linesEl) linesEl.textContent =
      lines + (lines === 1 ? " line" : " lines");
  }
  function updateGutter(){
    syncEditor("file-content", "file-gutter", "file-lncol", "file-lines");
  }
  function updateNewfileGutter(){
    syncEditor("newfile-content", "newfile-gutter",
      "newfile-lncol", "newfile-lines");
  }
  function wireEditor(areaId, sync){
    var area = document.getElementById(areaId);
    if(!area) return;
    ["input","click","keyup","focus","select"].forEach(function(ev){
      area.addEventListener(ev, sync);
    });
    area.addEventListener("scroll", function(){
      var gutter = document.getElementById(
        areaId === "file-content" ? "file-gutter" : "newfile-gutter");
      if(gutter) gutter.style.transform =
        "translateY(" + (-area.scrollTop) + "px)";
    });
  }
  /* Find in file (29 Dec 2026): literal, case-insensitive search inside
   * the editor textarea. Typing only counts matches so focus stays in
   * the find box; Next/Previous (or Enter / Shift+Enter) jump to a
   * match, select it and scroll it into view. Find only, no replace. */
  var fileFind = { matches: [], index: -1 };
  function fileFindEls(){
    return {
      input: document.getElementById("file-find"),
      count: document.getElementById("file-find-count"),
      prev: document.getElementById("file-find-prev"),
      next: document.getElementById("file-find-next"),
      area: document.getElementById("file-content")
    };
  }
  function computeFileFind(){
    var els = fileFindEls();
    var query = els.input.value;
    fileFind.matches = [];
    if(query){
      var hay = els.area.value.toLowerCase();
      var needle = query.toLowerCase();
      var at = hay.indexOf(needle);
      while(at !== -1){
        fileFind.matches.push(at);
        at = hay.indexOf(needle, at + Math.max(needle.length, 1));
      }
    }
    if(fileFind.index >= fileFind.matches.length) fileFind.index = fileFind.matches.length - 1;
    updateFileFindCount();
  }
  function updateFileFindCount(){
    var els = fileFindEls();
    var n = fileFind.matches.length;
    els.prev.disabled = n === 0;
    els.next.disabled = n === 0;
    if(!els.input.value) els.count.textContent = "";
    else if(n === 0) els.count.textContent = "No matches found";
    else if(fileFind.index >= 0) els.count.textContent = (fileFind.index + 1) + " of " + n + (n === 1 ? " match" : " matches");
    else els.count.textContent = n + (n === 1 ? " match" : " matches");
  }
  function jumpFileFind(step){
    if(!fileFind.matches.length) return;
    var els = fileFindEls();
    fileFind.index = fileFind.index < 0
      ? (step > 0 ? 0 : fileFind.matches.length - 1)
      : (fileFind.index + step + fileFind.matches.length) % fileFind.matches.length;
    var start = fileFind.matches[fileFind.index];
    var end = start + els.input.value.length;
    els.area.focus();
    els.area.setSelectionRange(start, end);
    var line = els.area.value.slice(0, start).split("\n").length - 1;
    var lineHeight = 13 * 1.65;
    els.area.scrollTop = Math.max(0, (line - 3) * lineHeight);
    updateGutter();
    updateFileFindCount();
  }
  function resetFileFind(){
    var els = fileFindEls();
    if(els.input) els.input.value = "";
    fileFind = { matches: [], index: -1 };
    if(els.count) updateFileFindCount();
  }
  document.getElementById("file-find").addEventListener("input", function(){
    fileFind.index = -1;
    computeFileFind();
  });
  document.getElementById("file-find").addEventListener("keydown", function(e){
    if(e.key === "Enter"){ e.preventDefault(); jumpFileFind(e.shiftKey ? -1 : 1); }
    else if(e.key === "Escape" && this.value){
      e.preventDefault(); e.stopPropagation();
      this.value = ""; fileFind.index = -1; computeFileFind();
    }
  });
  document.getElementById("file-find-next").addEventListener("click", function(){ jumpFileFind(1); });
  document.getElementById("file-find-prev").addEventListener("click", function(){ jumpFileFind(-1); });
  function openFile(p, item){
    var client = ghClient();
    if(!client){ toast("GitHub is unavailable right now. Please try again in a moment."); return; }
    fileEdit = null;
    document.getElementById("file-title").textContent = item.path;
    document.getElementById("file-sub").textContent =
      "Loading from " + p.repo + "…";
    document.getElementById("file-error").innerHTML = "";
    resetFileFind();
    document.getElementById("file-editor-area").style.display = "none";
    document.getElementById("file-save").style.display = "none";
    document.getElementById("file-github-link").innerHTML =
      githubLinkHTML(item.htmlUrl, "View on GitHub");
    openModal("file-modal");
    client.getFile(p.repo, item.path, p.repoBranch || undefined)
      .then(function(file){
        var binary = file.text === null || file.tooLarge ||
          (file.text && file.text.indexOf("\u0000") !== -1) ||
          !isEditableName(file.name);
        if(binary){
          document.getElementById("file-sub").textContent =
            formatSize(file.size) + " · " + p.repo;
          document.getElementById("file-error").innerHTML =
            '<div class="notice gray">' +
            svgIcon('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>', 18) +
            '<div>' + (file.tooLarge || file.size > MAX_EDIT_BYTES
              ? "This file is larger than " + formatSize(MAX_EDIT_BYTES) +
                ", so DevDeck does not open it in the editor. Upload a new version to replace it, or open it on GitHub."
              : "This is not a text file, so it cannot be edited here. Upload a new version to replace it, or open it on GitHub.") +
            '</div></div>';
          document.getElementById("file-github-link").innerHTML =
            githubLinkHTML(file.htmlUrl || item.htmlUrl, "View on GitHub");
          return;
        }
        fileEdit = { project:p, item:file, sha:file.sha };
        document.getElementById("file-sub").textContent =
          formatSize(file.size) + " · " + p.repo +
          (p.repoBranch ? " · branch " + p.repoBranch : "") +
          ". Saving commits straight to GitHub.";
        document.getElementById("file-editor-area").style.display = "";
        document.getElementById("file-save").style.display = "";
        var fileArea = document.getElementById("file-content");
        fileArea.value = file.text || "";
        fileArea.scrollTop = 0;
        try { fileArea.setSelectionRange(0, 0); } catch(e){}
        document.getElementById("file-message").value =
          "Update " + file.path + " from DevDeck";
        document.getElementById("file-github-link").innerHTML =
          githubLinkHTML(file.htmlUrl, "View on GitHub");
        updateGutter();
      }, function(err){
        document.getElementById("file-sub").textContent = p.repo;
        document.getElementById("file-error").innerHTML =
          '<div class="notice amber">' + warnIcon +
          '<div><b>File not opened.</b> ' +
          esc(err && err.message ? err.message
            : "GitHub could not return this file.") + '</div></div>';
        refreshGithubState(); renderGitHub();
      });
  }
  wireEditor("file-content", updateGutter);
  wireEditor("newfile-content", updateNewfileGutter);
  document.getElementById("file-content").addEventListener("input", function(){
    computeFileFind();
  });
  document.getElementById("file-content").addEventListener("keydown", function(e){
    if(e.key === "Tab"){
      e.preventDefault();
      var start = this.selectionStart;
      this.setRangeText("  ", start, this.selectionEnd, "end");
      updateGutter();
    }
  });
  document.getElementById("file-save").addEventListener("click", function(){
    if(!fileEdit) return;
    var client = ghClient();
    if(!client){ toast("GitHub is unavailable right now. Please try again in a moment."); return; }
    var p = fileEdit.project, item = fileEdit.item;
    var btn = this;
    btn.disabled = true;
    btn.innerHTML = '<span class="spin"></span> Saving to GitHub…';
    document.getElementById("file-error").innerHTML = "";
    client.putFile(p.repo, item.path, {
      contentBase64: DevDeckGitHub.textToBase64(
        document.getElementById("file-content").value),
      message: document.getElementById("file-message").value.trim() ||
        ("Update " + item.path + " from DevDeck"),
      sha: fileEdit.sha,
      branch: p.repoBranch || undefined
    }).then(function(result){
      btn.disabled = false;
      btn.textContent = "Save to GitHub";
      fileEdit = null;
      closeModals();
      filesNotice = {
        projectId: p.id, ok: true,
        html: "<b>Saved and verified:</b> <span class=\"mono\">" +
          esc(item.path) + "</span> was committed to " +
          '<span class="mono">' + esc(p.repo) + "</span>." +
          githubLinkHTML(result.commitUrl || result.htmlUrl,
            "View the commit on GitHub")
      };
      filesState.loadedKey = "";
      loadFiles(p, true);
      renderFiles(p);
      toast(item.path + " saved to GitHub.");
    }, function(err){
      btn.disabled = false;
      btn.textContent = "Save to GitHub";
      document.getElementById("file-error").innerHTML =
        '<div class="notice amber">' + warnIcon +
        '<div><b>Not saved.</b> ' +
        esc(err && err.message ? err.message
          : "GitHub did not accept this change.") + '</div></div>';
      refreshGithubState(); renderGitHub();
    });
  });
  function openNewFile(p){
    document.getElementById("newfile-sub").textContent =
      "Created in " + p.repo +
      (filesState.path ? " under " + filesState.path + "/" : "") +
      " as a real commit on GitHub.";
    document.getElementById("newfile-path").value =
      filesState.path ? filesState.path + "/" : "";
    document.getElementById("newfile-content").value = "";
    updateNewfileGutter();
    document.getElementById("newfile-message").value = "";
    document.getElementById("newfile-error").innerHTML = "";
    openModal("newfile-modal");
    setTimeout(function(){
      var i = document.getElementById("newfile-path");
      i.focus();
      i.setSelectionRange(i.value.length, i.value.length);
    }, 50);
  }
  document.getElementById("newfile-save").addEventListener("click", function(){
    var p = launchProject();
    if(!p) return;
    var client = ghClient();
    if(!client){ toast("GitHub is unavailable right now. Please try again in a moment."); return; }
    var path = DevDeckGitHub.cleanPath(
      document.getElementById("newfile-path").value);
    var errorBox = document.getElementById("newfile-error");
    if(!DevDeckGitHub.isSafePath(path) || path.slice(-1) === "/"){
      errorBox.innerHTML = '<div class="notice amber">' + warnIcon +
        '<div><b>Check the path.</b> Give a file name, for example notes.txt or docs/guide.md.</div></div>';
      document.getElementById("newfile-path").focus();
      return;
    }
    var btn = this;
    btn.disabled = true;
    btn.innerHTML = '<span class="spin"></span> Creating on GitHub…';
    errorBox.innerHTML = "";
    /* Never overwrite from New file: check first, honestly. */
    client.getFile(p.repo, path, p.repoBranch || undefined)
      .then(function(){
        throw new Error("exists");
      }, function(err){
        if(err && err.status === 404) return null;
        throw err;
      })
      .then(function(){
        return client.putFile(p.repo, path, {
          contentBase64: DevDeckGitHub.textToBase64(
            document.getElementById("newfile-content").value),
          message: document.getElementById("newfile-message").value.trim() ||
            ("Create " + path + " from DevDeck"),
          branch: p.repoBranch || undefined
        });
      })
      .then(function(result){
        btn.disabled = false;
        btn.textContent = "Create file on GitHub";
        closeModals();
        filesNotice = {
          projectId: p.id, ok: true,
          html: "<b>File created and verified:</b> <span class=\"mono\">" +
            esc(path) + "</span> is now in " +
            '<span class="mono">' + esc(p.repo) + "</span>." +
            githubLinkHTML(result.commitUrl || result.htmlUrl,
              "View the commit on GitHub")
        };
        filesState.loadedKey = "";
        loadFiles(p, true);
        renderFiles(p);
        toast(path + " created on GitHub.");
      }, function(err){
        btn.disabled = false;
        btn.textContent = "Create file on GitHub";
        errorBox.innerHTML = '<div class="notice amber">' + warnIcon +
          '<div><b>Not created.</b> ' + esc(
            err && err.message === "exists"
              ? path + " already exists in this repository. Open it from the file list to edit it instead."
              : (err && err.message ? err.message
                  : "GitHub did not accept this file.")) +
          '</div></div>';
        refreshGithubState(); renderGitHub();
      });
  });
  function deleteRepoFile(p, item){
    askConfirm(
      "Delete " + item.name + "?",
      item.path + " will be deleted from " + p.repo +
        " in a new commit on GitHub. The file stays in the " +
        "repository history, but it leaves the current branch.",
      "Delete file", false)
    .then(function(yes){
      if(!yes) return null;
      var client = ghClient();
      if(!client){
        toast("GitHub is unavailable right now. Please try again in a moment.");
        return null;
      }
      return client.deleteFile(p.repo, item.path, {
        message: "Delete " + item.path + " from DevDeck",
        sha: item.sha,
        branch: p.repoBranch || undefined
      }).then(function(result){
        filesNotice = {
          projectId: p.id, ok: true,
          html: "<b>Deleted and verified:</b> <span class=\"mono\">" +
            esc(item.path) + "</span> was removed from " +
            '<span class="mono">' + esc(p.repo) + "</span>." +
            githubLinkHTML(result.commitUrl, "View the commit on GitHub")
        };
        filesState.loadedKey = "";
        loadFiles(p, true);
        renderFiles(p);
        toast(item.path + " deleted from GitHub.");
      }, function(err){
        filesNotice = {
          projectId: p.id, ok: false,
          html: "<b>Not deleted.</b> " +
            esc(err && err.message ? err.message
              : "GitHub did not delete this file.")
        };
        renderFiles(p);
        refreshGithubState(); renderGitHub();
      });
    });
  }

  /* ---------- Feedback inbox (per project, own workspace only) ---------- */
  function renderFeedback(p){
    var list = document.getElementById("fb-list");
    var items = feedbackOf(p);
    document.getElementById("fb-count").textContent =
      items.filter(function(f){ return f.status === "New"; }).length + " new · " + items.length + " total";
    if(!items.length){
      list.innerHTML = '<div class="empty"><div class="big">No feedback yet</div>' +
        '<p>Bug reports and feedback for ' + esc(p.name) + ' will land here — new, seen, fixed.</p></div>';
      return;
    }
    list.innerHTML = items.map(function(f, i){
      return '<div class="fb-row"><div class="fb-top"><span class="who">' + esc(f.name) + '</span>' +
        '<span class="tag' + (f.type === "Bug report" ? " red" : "") + '">' + esc(f.type) + '</span>' +
        '<span class="when">' + esc(f.when) + '</span></div>' +
        '<p class="fb-msg">' + esc(f.message) + '</p>' +
        '<div class="fb-actions"><span class="lbl">Status:</span>' +
        ["New","Seen","Fixed"].map(function(s){
          return '<button type="button" class="stbtn' + (f.status === s ? " active-" + s.toLowerCase() : "") +
            '" data-fb-status="' + i + ':' + s + '" aria-pressed="' + (f.status === s) + '">' + s + '</button>';
        }).join("") + '</div></div>';
    }).join("");
    list.querySelectorAll("[data-fb-status]").forEach(function(b){
      b.addEventListener("click", function(){
        var parts = b.dataset.fbStatus.split(":");
        var item = items[Number(parts[0])];
        if(!item || item.status === parts[1]) return;
        item.status = parts[1];
        renderFeedback(p); renderHome(); renderInsights();
        toast("Feedback from " + item.name + " marked " + item.status + ".");
      });
    });
  }
  document.getElementById("fb-send-btn").addEventListener("click", function(){
    var p = launchProject();
    if(!p){ toast("Add a project first."); return; }
    document.getElementById("fb-sub").textContent =
      "As a user of " + p.name + " would. It lands in " + p.name + "'s inbox marked New.";
    openModal("feedback-modal");
    setTimeout(function(){ document.getElementById("fb-name").focus(); }, 50);
  });
  document.getElementById("fb-submit").addEventListener("click", function(){
    var p = launchProject();
    if(!p) return;
    var name = document.getElementById("fb-name").value.trim();
    var msg = document.getElementById("fb-msg").value.trim();
    if(!name){ toast("Add your name so the inbox shows who sent it."); document.getElementById("fb-name").focus(); return; }
    if(!msg){ toast("Write the feedback message first."); document.getElementById("fb-msg").focus(); return; }
    var btn = this;
    btn.disabled = true;
    btn.innerHTML = '<span class="spin"></span> Sending…';
    setTimeout(function(){
      feedbackOf(p).unshift({name:name, type:document.getElementById("fb-type").value,
        message:msg, status:"New", when:"Just now"});
      document.getElementById("fb-name").value = "";
      document.getElementById("fb-msg").value = "";
      btn.disabled = false;
      btn.textContent = "Send feedback";
      closeModals(); renderFeedback(p); renderHome(); renderInsights();
      toast("Feedback sent — it is now in " + p.name + "'s inbox, marked New.");
    }, 550);
  });
  function selectLaunch(id){ launchId = id; syncWorkspace(); renderTabs(); renderLaunch(); }

  document.getElementById("uptime-btn").addEventListener("click", function(){
    toast("Live checks are coming soon — DevDeck does not fake a status.");
  });
  document.getElementById("changelog-btn").addEventListener("click", function(){
    var p = launchProject();
    if(!p){ toast("Add a project first — the changelog is generated from its releases."); return; }
    document.getElementById("cl-title").textContent = p.name + " — changelog";
    document.getElementById("cl-body").innerHTML = p.releases.length ? p.releases.map(function(r){
      return '<div class="cl-entry"><span class="relver">' + esc(r.v) + '</span> ' +
        (r.state === "Live" ? '<span class="pill green">Live</span>' : '<span class="pill amber">Draft — not public yet</span>') +
        '<p class="note">' + esc(r.note) + '</p></div>';
    }).join("") : '<div class="empty"><div class="big">No releases yet</div><p>The changelog is generated from release notes, so it starts with your first release.</p></div>';
    openModal("changelog-modal");
  });
  document.getElementById("cl-copy").addEventListener("click", function(){
    var p = launchProject();
    if(!p) return;
    var text = p.name + " — changelog\n\n" + p.releases.map(function(r){
      return r.v + " (" + r.state + ")\n" + r.note;
    }).join("\n\n");
    function done(){ toast(p.name + " changelog copied."); }
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(text).then(done, function(){ toast("Copy was blocked here — the changelog above is the full text."); });
    } else {
      toast("Copy is not available here — the changelog above is the full text.");
    }
  });

  /* ---------- Preview ---------- */
  var previewProject = null;
  function openPreview(p){
    previewProject = p;
    var prog = checkProgress(p);
    var pend = pendingItems(p);
    document.getElementById("pv-visual").innerHTML = cardArt(p) +
      (isLive(p)
        ? '<span class="live-pill"><span class="dot"></span>Live</span>'
        : '<span class="live-pill draft"><span class="dot"></span>Draft</span>') +
      '<span class="ver-pill">'+esc(p.version)+'</span>';
    var pvStatus = document.getElementById("pv-status");
    pvStatus.className = "pill " + (isLive(p) ? "green" : "amber");
    pvStatus.textContent = isLive(p) ? "● Live" : "Draft";
    document.getElementById("pv-download").textContent = isLive(p) ? "Live — latest APK" : "Not launched yet";
    document.getElementById("pv-name").textContent = p.name;
    document.getElementById("pv-desc").textContent = p.desc;
    document.getElementById("pv-version").textContent = p.version;
    document.getElementById("pv-platform").textContent = p.platform;
    document.getElementById("pv-checklist").textContent = prog.done + "/" + prog.total +
      (pend.length ? " — " + pend.map(function(c){ return c.t.toLowerCase(); }).join(", ") + " pending" : " — all done");
    document.getElementById("pv-bar").style.width = Math.round(prog.done / prog.total * 100) + "%";
    var pvRepo = document.getElementById("pv-repo-area");
    pvRepo.innerHTML = repoAreaHTML(p);
    wireRepoArea(pvRepo, p, "preview");
    var area = document.getElementById("pv-link-area");
    if(p.liveUrl){
      area.innerHTML =
        '<div class="notice gray">' + svgIcon('<path d="M10 14a5 5 0 0 0 7.1 0l2.8-2.8a5 5 0 0 0-7-7.1L11.5 5.5"/><path d="M14 10a5 5 0 0 0-7.1 0L4.1 12.8a5 5 0 0 0 7 7.1l1.4-1.4"/>',18) +
        '<div><b>Live site</b><br><span class="mono">'+esc(p.liveUrl)+'</span></div></div>' +
        '<a class="btn primary" style="width:100%;justify-content:center;min-height:46px" href="'+esc(p.liveUrl)+'" target="_blank" rel="noopener">Open live site ↗</a>';
    } else {
      area.innerHTML =
        '<div class="notice ' + (isLive(p) ? "amber" : "gray") + '">' + (isLive(p) ? warnIcon : svgIcon('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',18)) +
        '<div><b>Live link not added yet</b><br>' + (isLive(p)
          ? esc(p.name) + ' is live, but its exact live link is not recorded in DevDeck yet, so there is nothing honest to open. Add it here and Preview will use it.'
          : esc(p.name) + ' is not live yet. When it goes live, add its link here and Preview will use it.') + '</div></div>' +
        '<div class="addlink">' +
          '<input id="pv-add-url" type="url" inputmode="url" placeholder="https://…" aria-label="Live link for '+esc(p.name)+'">' +
          '<button type="button" class="btn primary" id="pv-add-btn" style="min-height:44px">Add live link</button>' +
        '</div>';
      document.getElementById("pv-add-btn").addEventListener("click", function(){
        var val = document.getElementById("pv-add-url").value.trim();
        if(!/^https?:\/\/[^\s]+\.[^\s]+/.test(val)){
          toast("Paste the full live link, starting with https://");
          return;
        }
        p.liveUrl = val;
        renderInsights();
        openPreview(p);
        toast("Live link added for " + p.name + ".");
      });
    }
    openModal("preview-modal");
  }
  document.getElementById("pv-test").addEventListener("click", function(){
    if(previewProject){ closeModals(); openTest(previewProject); }
  });
  document.getElementById("pv-launch").addEventListener("click", function(){
    if(previewProject) selectLaunch(previewProject.id);
    closeModals(); go("launch");
  });

  /* ---------- Test (honest checks on what DevDeck knows) ---------- */
  var testProject = null, testRunToken = 0;
  function testChecks(p){
    var prog = checkProgress(p);
    var pend = pendingItems(p);
    return [
      { t:"Version recorded",
        result: p.version ? "pass" : "pending",
        s: p.version ? "Latest version on record is " + p.version + "." : "No version recorded yet." },
      { t:"Launch checklist",
        result: pend.length ? "pending" : "pass",
        s: prog.done + "/" + prog.total + " done" + (pend.length
          ? " — still pending: " + pend.map(function(c){ return c.t.toLowerCase(); }).join(", ") + "."
          : " — every item is done.") },
      { t:"Live link",
        result: p.liveUrl ? "pass" : "pending",
        s: p.liveUrl ? "Recorded: " + p.liveUrl : "Live link not added yet — add it from Preview." },
      { t:"GitHub repository",
        result: (p.repo && p.repoVerified) ? "pass" : "pending",
        s: p.repo
          ? (p.repoVerified
            ? "Verified on GitHub: " + p.repo + " — " + repoStatusText(p) + "."
            : "Repository name saved: " + p.repo + ", but not checked on GitHub yet. Connect GitHub and link it again to verify.")
          : "No repository linked yet for " + p.name + ". Connect GitHub and link one in the GitHub tab." },
      { t:"Website status",
        result: "notchecked",
        s: "Not checked yet. Live up/down checks are coming soon, so DevDeck does not fake a pass." },
      { t:"Feedback inbox",
        result: feedbackOf(p).length ? "pass" : "pending",
        s: feedbackOf(p).length
          ? feedbackOf(p).length + " feedback item" + (feedbackOf(p).length > 1 ? "s" : "") + " in the inbox, " +
            feedbackOf(p).filter(function(f){ return f.status === "New"; }).length + " still New."
          : "No feedback received yet — try Send feedback in the Launch tab." }
    ];
  }
  function resultPill(result){
    if(result === "pass") return '<span class="pill green">Pass</span>';
    if(result === "pending") return '<span class="pill amber">Pending</span>';
    return '<span class="pill gray">Not checked</span>';
  }
  function openTest(p){
    testProject = p;
    document.getElementById("test-title").textContent = "Test " + p.name;
    openModal("test-modal");
    runTest();
  }
  function runTest(){
    if(!testProject) return;
    var p = testProject;
    var checks = testChecks(p);
    var token = ++testRunToken;
    var wrap = document.getElementById("test-steps");
    var bar = document.getElementById("test-bar");
    var summary = document.getElementById("test-summary");
    bar.style.width = "0%";
    summary.textContent = "Running checks for " + p.name + "…";
    wrap.innerHTML = checks.map(function(c){
      return '<div class="teststep"><span class="tic">'+svgIcon('<circle cx="12" cy="12" r="3"/>',14)+'</span>' +
        '<div style="min-width:0"><div class="tt">'+esc(c.t)+'</div><div class="ts">Waiting…</div></div>' +
        '<span class="tres"></span></div>';
    }).join("");
    var rows = wrap.querySelectorAll(".teststep");
    var counts = {pass:0, pending:0, notchecked:0};
    checks.forEach(function(c, i){
      setTimeout(function(){
        if(token !== testRunToken) return;
        rows[i].classList.add("running");
        rows[i].querySelector(".tic").innerHTML = svgIcon('<path d="M21 12a9 9 0 1 1-6.2-8.6"/>',14);
        rows[i].querySelector(".ts").textContent = "Checking…";
      }, i * 520);
      setTimeout(function(){
        if(token !== testRunToken) return;
        counts[c.result]++;
        rows[i].classList.remove("running");
        rows[i].classList.add(c.result);
        rows[i].querySelector(".tic").innerHTML = c.result === "pass"
          ? svgIcon('<path d="m4.5 12.5 5 5 10-11"/>',14)
          : c.result === "pending"
            ? svgIcon('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',14)
            : svgIcon('<circle cx="12" cy="12" r="9"/><path d="M5.5 5.5l13 13"/>',14);
        rows[i].querySelector(".ts").textContent = c.s;
        rows[i].querySelector(".tres").innerHTML = resultPill(c.result);
        bar.style.width = Math.round((i + 1) / checks.length * 100) + "%";
        if(i === checks.length - 1){
          summary.textContent = "Done: " + counts.pass + " pass, " + counts.pending + " pending, " +
            counts.notchecked + " not checked. Pending and not-checked items are real open work, not failures DevDeck is hiding.";
        }
      }, i * 520 + 460);
    });
  }
  document.getElementById("test-rerun").addEventListener("click", runTest);

  /* ---------- Launch flow (real GitHub publishing) ---------- */
  function openLaunch(){
    var p = launchProject();
    if(!p){ toast("Add a project first, then launch it from here."); return; }
    refreshGithubState();
    var prog = checkProgress(p);
    var pend = pendingItems(p);
    document.getElementById("launch-form-view").style.display = "";
    document.getElementById("launch-success-view").style.display = "none";
    document.getElementById("launch-title").textContent = "Launch " + p.name;
    document.getElementById("launch-sub").textContent =
      "Checklist " + prog.done + "/" + prog.total + " done. Confirm the target, version and release notes, then launch.";
    document.getElementById("launch-target").innerHTML =
      '<div class="row"><span class="k">Product</span><span class="v">'+esc(p.name)+'</span></div>' +
      '<div class="row"><span class="k">Version</span><span class="v mono" id="lc-target-version">'+esc(p.version)+'</span></div>' +
      '<div class="row"><span class="k">Repository</span><span class="v">' +
        (p.repo ? '<span class="mono">'+esc(p.repo)+'</span>' +
          (p.repoVerified ? ' — ' + esc(p.repoPrivate ? "private" : "public") +
            (p.repoBranch ? ", default branch " + esc(p.repoBranch) : "") : " — not verified yet")
          : 'No repository linked yet') + '</span></div>' +
      '<div class="row"><span class="k">GitHub</span><span class="v">' +
        (githubConnected ? "Connected — this publishes a real release"
          : (githubNeedsReconnect() ? "Reconnect GitHub to publish"
                                     : "Not connected")) + '</span></div>';
    var blocked = !p.repo || !githubConnected;
    var blockHTML;
    if(!p.repo){
      blockHTML = '<div class="notice amber">' + warnIcon +
        '<div><b>No repository linked yet.</b> Link ' + esc(p.name) +
        '\'s GitHub repository first, so the release publishes to the right place. ' +
        '<button type="button" class="linkbtn" id="lc-link">Link repository</button></div></div>';
    } else if(!githubConnected){
      blockHTML = '<div class="notice amber">' + warnIcon +
        '<div><b>' + (githubNeedsReconnect() ? "Reconnect GitHub to publish." : "Connect GitHub to publish.") +
        '</b> Launching publishes a real release to <span class="mono">' + esc(p.repo) +
        '</span>, which needs your GitHub connection in this session. ' +
        '<button type="button" class="linkbtn" id="lc-connect">' +
        (githubNeedsReconnect() ? "Reconnect GitHub" : "Connect GitHub") +
        '</button></div></div>';
    } else {
      blockHTML = '<div class="notice gray">' + svgIcon('<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M12 11v5"/>',18) +
        '<div><b>This publishes for real.</b> Launching creates a published release on GitHub in ' +
        '<span class="mono">' + esc(p.repo) + '</span>' +
        (p.repoVerified
          ? (p.repoPrivate
            ? '. The repository is private, so only people with access to it can see the release.'
            : '. The repository is public, so anyone can see and download the release.')
          : '. DevDeck checks the repository on GitHub before publishing.') +
        '</div></div>';
    }
    document.getElementById("launch-block").innerHTML = blockHTML;
    var lcLink = document.getElementById("lc-link");
    if(lcLink) lcLink.addEventListener("click", function(){ closeModals(); openRepo(p, "launch"); });
    var lcConnect = document.getElementById("lc-connect");
    if(lcConnect) lcConnect.addEventListener("click", function(){ closeModals(); openGitHub("launch"); });
    var confirmBtn = document.getElementById("lc-confirm");
    confirmBtn.innerHTML = '<svg class="bic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 15c-1.5 1.2-2 5-2 5s3.8-.5 5-2"/><path d="M14 4c3-2 7-2 7-2s0 4-2 7l-8 8H7v-4l7-9Z"/><circle cx="15" cy="9" r="2"/></svg> Launch now';
    confirmBtn.disabled = blocked;
    confirmBtn.style.opacity = blocked ? ".45" : "";
    confirmBtn.style.cursor = blocked ? "not-allowed" : "";
    document.getElementById("launch-warning").innerHTML = pend.length
      ? '<div class="notice amber">' + warnIcon + '<div><b>' + pend.length + ' checklist item' + (pend.length > 1 ? 's are' : ' is') +
        ' still pending:</b> ' + esc(pend.map(function(c){ return c.t.toLowerCase(); }).join(", ")) +
        '. You can still launch, but this warning is there so nothing ships half-checked.</div></div>'
      : '<div class="notice gray">' + svgIcon('<path d="m4.5 12.5 5 5 10-11"/>',18) +
        '<div><b>Checklist complete.</b> Every launch item is done for ' + esc(p.name) + '.</div></div>';
    document.getElementById("launch-error").innerHTML = "";
    document.getElementById("lc-version").value = p.version;
    document.getElementById("lc-notes").value = "";
    document.getElementById("lc-file").value = "";
    openModal("launch-modal");
    setTimeout(function(){ document.getElementById("lc-version").focus(); }, 50);
  }
  document.getElementById("launch-btn").addEventListener("click", openLaunch);
  document.getElementById("lc-version").addEventListener("input", function(e){
    var t = document.getElementById("lc-target-version");
    if(t) t.textContent = e.target.value.trim() || "—";
  });
  function launchError(message){
    document.getElementById("launch-error").innerHTML =
      '<div class="notice amber">' + warnIcon +
      '<div><b>Not launched.</b> ' + esc(message) + '</div></div>';
  }
  document.getElementById("lc-confirm").addEventListener("click", function(){
    var p = launchProject();
    if(!p) return;
    refreshGithubState();
    var v = document.getElementById("lc-version").value.trim();
    if(!v){ toast("Enter the version to launch, for example " + p.version + "."); return; }
    if(!p.repo){ launchError("Link a GitHub repository first, then launch."); return; }
    if(!githubConnected){
      launchError("Connect GitHub first — launching publishes a real release and needs your GitHub connection in this session.");
      renderGitHub();
      return;
    }
    var notes = document.getElementById("lc-notes").value.trim() ||
      "Released from DevDeck.";
    var fileInput = document.getElementById("lc-file");
    var file = fileInput.files && fileInput.files.length
      ? fileInput.files[0] : null;
    var tag = window.DevDeckGitHub
      ? DevDeckGitHub.normalizeTag(v) : v;
    var confirmBtn = this;
    confirmBtn.disabled = true;
    confirmBtn.innerHTML = '<span class="spin"></span> Checking repository…';
    document.getElementById("launch-error").innerHTML = "";
    /* Verify the repository (and publish permission) on GitHub
       before asking for the final public-publish confirmation. */
    verifyRepo(p.repo).then(function(info){
      applyRepoInfo(p, info);
      syncWorkspace(); renderLaunch();
      confirmBtn.disabled = false;
      confirmBtn.innerHTML = '<svg class="bic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 15c-1.5 1.2-2 5-2 5s3.8-.5 5-2"/><path d="M14 4c3-2 7-2 7-2s0 4-2 7l-8 8H7v-4l7-9Z"/><circle cx="15" cy="9" r="2"/></svg> Launch now';
      if(!info.canPush){
        launchError("Your GitHub account cannot publish to " + info.fullName +
          ". Ask the repository owner for write access, or link a repository you can publish to. Nothing was published.");
        return;
      }
      openConfirm(
        "Publish " + p.name + " " + tag + " to GitHub?",
        "This publishes a real release (" + tag + ") in " + info.fullName +
        (info.privateRepo
          ? ". The repository is private, so only people with access to it can see the release."
          : ". The repository is public, so anyone can see and download this release.") +
        (file
          ? " The file " + file.name + " will be uploaded with the release."
          : " No APK file is chosen, so the release will be published with notes only.") +
        " This cannot be undone from DevDeck.",
        "Publish to GitHub",
        function(){ publishLaunch(p, tag, notes, file); },
        true,
        function(){ openModal("launch-modal"); });
    }, function(err){
      confirmBtn.disabled = false;
      confirmBtn.innerHTML = '<svg class="bic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 15c-1.5 1.2-2 5-2 5s3.8-.5 5-2"/><path d="M14 4c3-2 7-2 7-2s0 4-2 7l-8 8H7v-4l7-9Z"/><circle cx="15" cy="9" r="2"/></svg> Launch now';
      launchError((err && err.message ? err.message :
        "The repository could not be checked on GitHub.") +
        " Nothing was published.");
      refreshGithubState(); renderGitHub();
    });
  });
  function publishLaunch(p, tag, notes, file){
    var client = ghClient();
    if(!client){
      openModal("launch-modal");
      launchError("GitHub is unavailable right now. Nothing was published.");
      return;
    }
    openModal("launch-modal");
    var confirmBtn = document.getElementById("lc-confirm");
    confirmBtn.disabled = true;
    confirmBtn.innerHTML = '<span class="spin"></span> Publishing to GitHub…';
    document.getElementById("launch-error").innerHTML = "";
    client.publishRelease(p.repo, tag, notes, file).then(function(result){
      confirmBtn.disabled = false;
      /* Record in workspace history only after GitHub confirms. */
      var entry = { v: result.tag, note: notes, state: "Live",
                    repo: p.repo, url: result.url };
      if(result.asset) entry.assetName = result.asset.name;
      p.releases.unshift(entry);
      p.version = result.tag;
      p.activity = "Published to GitHub";
      p.repoLatestRelease = { tag: result.tag, url: result.url };
      p.repoLatestChecked = true;
      syncWorkspace();
      renderLaunch(); renderProjects(""); renderLatest(); renderInsights(); renderOnboarding();
      document.getElementById("launch-form-view").style.display = "none";
      document.getElementById("launch-success-view").style.display = "";
      document.getElementById("launch-success-title").textContent =
        p.name + " " + result.tag + " published";
      document.getElementById("launch-success-sub").textContent =
        result.tag + " is now a published release in " + p.repo + " on GitHub.";
      document.getElementById("launch-success-note").textContent = result.asset
        ? "The file " + result.asset.name + " was uploaded with the release. It is recorded at the top of the release history."
        : (result.assetError
          ? result.assetError
          : "Published with release notes only — no APK file was chosen. It is recorded at the top of the release history.");
      document.getElementById("launch-success-link").innerHTML =
        (result.url && /^https:\/\/github\.com\//.test(result.url))
          ? '<a class="btn primary" style="display:inline-flex;align-items:center;min-height:46px" href="' +
            esc(result.url) + '" target="_blank" rel="noopener noreferrer">View release on GitHub ↗</a>'
          : "";
      toast(p.name + " " + result.tag + " published to GitHub" +
        (result.asset ? " with " + result.asset.name + "." :
          (result.assetError ? ", but the file upload failed." :
           " with notes only.")));
    }, function(err){
      confirmBtn.disabled = false;
      confirmBtn.innerHTML = '<svg class="bic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 15c-1.5 1.2-2 5-2 5s3.8-.5 5-2"/><path d="M14 4c3-2 7-2 7-2s0 4-2 7l-8 8H7v-4l7-9Z"/><circle cx="15" cy="9" r="2"/></svg> Launch now';
      launchError((err && err.message ? err.message :
        "GitHub did not publish this release.") +
        " Nothing was recorded as launched.");
      refreshGithubState(); renderGitHub();
    });
  }

  /* ---------- Modals ---------- */
  function openModal(id){ document.getElementById(id).classList.add("on"); }
  function closeModals(){
    testRunToken++;
    /* Closing the confirm dialog any way other than Confirm —
       Cancel, Esc, backdrop — counts as cancelling, so callers
       waiting on the answer (for example an upload asking about
       overwriting a file) are never left hanging. */
    var confirmWasOpen = document.getElementById("confirm-modal")
      .classList.contains("on");
    var onCancel = confirmWasOpen ? confirmCancelAction : null;
    if(confirmWasOpen){ confirmAction = null; confirmCancelAction = null; }
    document.querySelectorAll(".modal").forEach(function(m){ m.classList.remove("on"); });
    if(onCancel) setTimeout(onCancel, 0);
  }
  document.querySelectorAll("[data-close-modal]").forEach(function(b){ b.addEventListener("click", closeModals); });
  document.querySelectorAll(".modal").forEach(function(m){
    m.addEventListener("click", function(e){ if(e.target === m) closeModals(); });
  });

  /* ---------- Confirm dialog ---------- */
  var confirmAction = null, confirmCancelAction = null;
  function openConfirm(title, sub, yesLabel, action, primary, onCancel){
    document.getElementById("confirm-title").textContent = title;
    document.getElementById("confirm-sub").textContent = sub;
    var yesBtn = document.getElementById("confirm-yes");
    yesBtn.textContent = yesLabel;
    yesBtn.className = "btn " + (primary ? "primary" : "danger");
    confirmAction = action;
    confirmCancelAction = onCancel || null;
    openModal("confirm-modal");
  }
  document.getElementById("confirm-yes").addEventListener("click", function(){
    var action = confirmAction;
    confirmAction = null; confirmCancelAction = null;
    closeModals();
    if(action) action();
  });
  document.getElementById("confirm-cancel").addEventListener("click", function(){
    /* Cancelling runs the caller's own cancel step when it gave
       one (for example returning to the launch form, or skipping
       one file in an upload). */
    var onCancel = confirmCancelAction;
    confirmAction = null; confirmCancelAction = null;
    if(onCancel) setTimeout(onCancel, 0);
  });

  /* ---------- Add / edit / delete project ---------- */
  var editingProject = null;
  function openAddProject(){
    editingProject = null;
    document.getElementById("proj-modal-title").textContent = "Add project";
    document.getElementById("proj-modal-sub").textContent =
      "The project goes into your private workspace, tied to your account.";
    document.getElementById("np-save").textContent = "Add project";
    document.getElementById("np-name").value = "";
    document.getElementById("np-desc").value = "";
    document.getElementById("np-url").value = "";
    document.getElementById("np-platform").value = "Web + Android";
    openModal("proj-modal");
    setTimeout(function(){ document.getElementById("np-name").focus(); }, 50);
  }
  function openEditProject(p){
    editingProject = p;
    document.getElementById("proj-modal-title").textContent = "Edit " + p.name;
    document.getElementById("proj-modal-sub").textContent =
      "Update the details DevDeck shows for this product everywhere — cards, Preview, Launch and Insights.";
    document.getElementById("np-save").textContent = "Save changes";
    document.getElementById("np-name").value = p.name;
    document.getElementById("np-desc").value = p.desc;
    document.getElementById("np-url").value = p.liveUrl || "";
    document.getElementById("np-platform").value = p.platform;
    openModal("proj-modal");
    setTimeout(function(){ document.getElementById("np-name").focus(); }, 50);
  }
  function confirmDeleteProject(p){
    openConfirm("Delete " + p.name + "?",
      "This removes " + p.name + ", its releases, checklist progress and feedback from your workspace. " +
      "This cannot be undone.",
      "Delete project",
      function(){
        projects = projects.filter(function(x){ return x.id !== p.id; });
        if(launchId === p.id) launchId = projects.length ? projects[0].id : null;
        syncWorkspace();
        closeDrawer();
        renderAll();
        go(projects.length ? "projects" : "home");
        toast(p.name + " deleted from your workspace.");
      });
  }
  document.getElementById("addproj-btn").addEventListener("click", openAddProject);
  document.getElementById("addproj-home").addEventListener("click", openAddProject);
  document.querySelectorAll("[data-add-project]").forEach(function(b){
    b.addEventListener("click", openAddProject);
  });
  document.getElementById("np-save").addEventListener("click", function(){
    var name = document.getElementById("np-name").value.trim();
    if(!name){ toast("Give the product a name first."); document.getElementById("np-name").focus(); return; }
    var desc = document.getElementById("np-desc").value.trim() || "New product";
    var url = document.getElementById("np-url").value.trim();
    if(url && !/^https?:\/\/[^\s]+\.[^\s]+/.test(url)){
      toast("The live link should start with https:// — or leave it blank for now.");
      document.getElementById("np-url").focus();
      return;
    }
    var platform = document.getElementById("np-platform").value;
    if(editingProject){
      var p = editingProject;
      p.name = name; p.desc = desc; p.platform = platform;
      p.initial = name.charAt(0).toUpperCase();
      if(url) p.liveUrl = url; else delete p.liveUrl;
      editingProject = null;
      closeModals(); renderAll();
      toast(name + " updated across your workspace.");
      return;
    }
    var checks = {}; CHECK_ITEMS.forEach(function(c){ checks[c.id] = 0; });
    var np = {
      id:"p"+Date.now(), name:name, desc:desc, version:"v0.1.0",
      platform:platform,
      initial:name.charAt(0).toUpperCase(), activity:"Draft — not launched yet",
      tone:projects.length % TONES.length, icon:"box",
      checks:checks, feedback:[],
      releases:[{v:"v0.1.0", note:"First draft release.", state:"Draft"}]
    };
    if(url) np.liveUrl = url;
    projects.push(np);
    launchId = np.id;
    syncWorkspace();
    closeModals(); renderAll();
    toast(name + " added to your private workspace. Next: connect GitHub and link its repository in the GitHub tab.");
    go("projects");
  });

  document.getElementById("newrelease-btn").addEventListener("click", function(){
    if(!launchProject()){ toast("Add a project first."); return; }
    document.getElementById("rel-modal-sub").textContent = "Draft a release for " + launchProject().name + ". It stays in your private workspace.";
    openModal("rel-modal");
    setTimeout(function(){ document.getElementById("nr-version").focus(); }, 50);
  });
  document.getElementById("nr-save").addEventListener("click", function(){
    var v = document.getElementById("nr-version").value.trim();
    if(!v){ toast("Enter a version, for example v1.0.13."); return; }
    var notes = document.getElementById("nr-notes").value.trim() || "Draft release notes.";
    launchProject().releases.unshift({v:v, note:notes, state:"Draft"});
    document.getElementById("nr-version").value = ""; document.getElementById("nr-notes").value = "";
    closeModals(); renderLaunch(); renderProjects(""); renderLatest(); renderInsights();
    toast("Draft release " + v + " saved for " + launchProject().name + ". Launch it from the Launch tab when you are ready.");
  });

  /* ---------- Account: profile, settings, GitHub, delete ---------- */
  function signInMethod(user){
    if(!user) return "—";
    if(user.via === "google") return "Google";
    if(user.via === "github") return "GitHub";
    return "Email code (6-digit OTP)";
  }
  function syncThemeSeg(){
    var dark = document.documentElement.dataset.theme === "dark";
    document.getElementById("theme-light-btn").classList.toggle("active", !dark);
    document.getElementById("theme-dark-btn").classList.toggle("active", dark);
  }
  function renderAccount(){
    persist();
    var user = currentUser;
    document.getElementById("acct-profile").innerHTML =
      '<div class="acct-row"><span class="k">Name</span><span class="v">' + esc(user ? user.name : "—") + '</span></div>' +
      '<div class="acct-row"><span class="k">Email</span><span class="v">' + esc(user ? user.email : "—") + '</span></div>' +
      (user && user.phoneSaved ? '<div class="acct-row"><span class="k">Phone</span><span class="v">Phone saved</span></div>' : '') +
      '<div class="acct-row"><span class="k">Sign-in method</span><span class="v">' + esc(signInMethod(user)) + '</span></div>' +
      '<div class="acct-row"><span class="k">Workspace</span><span class="v">' +
        "Private workspace — only you can see your projects and data" + '</span></div>';
    document.getElementById("acct-plan").innerHTML =
      '<div class="acct-row"><span class="k">Current plan</span><span class="v">' +
        "Free" + '</span></div>' +
      '<div class="acct-row"><span class="k">Projects</span><span class="v">' + projects.length +
        (projects.length === 1 ? " project — all free" : " projects — all free") + '</span></div>' +
      '<div class="acct-row"><span class="k">Pro</span><span class="v">Coming later — measured insights</span></div>';
    var notif = currentWorkspace && currentWorkspace.settings ? currentWorkspace.settings.notifications : true;
    var sw = document.getElementById("notif-switch");
    sw.classList.toggle("on", !!notif);
    sw.setAttribute("aria-checked", notif ? "true" : "false");
    syncThemeSeg();
    refreshGithubState();
    var ghReconnect = githubNeedsReconnect();
    document.getElementById("acct-github").innerHTML =
      '<div class="setrow" style="border-bottom:0;padding-top:2px">' +
        '<span class="gh-ic" style="width:44px;height:44px">' + GH_ICON + '</span>' +
        '<div class="st"><b>' + (githubConnected
          ? "GitHub connected"
          : (ghReconnect ? "Reconnect GitHub" : "GitHub not connected")) + '</b>' +
        '<span>' + (githubConnected
          ? "Connected in this session. DevDeck can create repositories, upload and edit files, and publish releases — only when you confirm."
          : (ghReconnect
            ? "Your GitHub connection is not available in this session. Reconnect to create or link repositories, use Files and publish releases."
            : "Connect GitHub to create or link real repositories, upload and edit files, and publish releases. Repository access is asked for only in that step, on GitHub's own consent screen.")) +
        '</span></div>' +
        (githubConnected
          ? '<button type="button" class="btn" id="acct-gh-btn">Disconnect</button>'
          : '<button type="button" class="btn dark" id="acct-gh-btn">' + GH_ICON +
            (ghReconnect ? "Reconnect GitHub" : "Connect GitHub") + '</button>') +
      '</div>';
    document.getElementById("acct-gh-btn").addEventListener("click", function(){
      if(githubConnected) disconnectGitHub();
      else openGitHub("account");
    });
    document.getElementById("acct-repos").innerHTML = projects.length ? projects.map(function(p){
      return '<div class="acct-row"><span class="k">' + esc(p.name) + '</span><span class="v">' +
        (p.repo ? '<span class="mono">' + esc(p.repo) + '</span>' +
          '<span style="display:block;color:var(--muted);font-weight:600;font-size:12.5px">' +
          esc(repoStatusText(p)) + '</span>' : "No repository linked yet") + '</span>' +
        '<span style="margin-left:auto"><button type="button" class="btn small" data-acct-repo="' + esc(p.id) + '">' +
        (p.repo ? "Change" : "Link repository") + '</button></span></div>';
    }).join("") : '<div class="acct-row"><span class="v" style="color:var(--muted);font-weight:600">No projects yet — add one, then link its repository here or in the GitHub tab.</span></div>';
    document.querySelectorAll("[data-acct-repo]").forEach(function(b){
      b.addEventListener("click", function(){
        var p = projects.filter(function(x){ return x.id === b.dataset.acctRepo; })[0];
        if(p) openRepo(p, "account");
      });
    });
  }
  document.getElementById("theme-light-btn").addEventListener("click", function(){
    document.documentElement.dataset.theme = "light"; syncThemeSeg();
  });
  document.getElementById("theme-dark-btn").addEventListener("click", function(){
    document.documentElement.dataset.theme = "dark"; syncThemeSeg();
  });
  document.getElementById("notif-switch").addEventListener("click", function(){
    if(!currentWorkspace) return;
    if(!currentWorkspace.settings) currentWorkspace.settings = {notifications:true};
    currentWorkspace.settings.notifications = !currentWorkspace.settings.notifications;
    renderAccount();
    toast(currentWorkspace.settings.notifications
      ? "Notifications on. No notifications are sent yet — this preference is saved for when they arrive."
      : "Notifications off for this workspace.");
  });
  /* ---------- Onboarding checklist (derived from your own workspace) ---------- */
  function renderOnboarding(){
    var anyRepo = projects.some(function(p){ return p.repo; });
    var anyLive = projects.some(function(p){ return isLive(p); });
    var anyChecklist = projects.some(function(p){ return checkProgress(p).done > 0; });
    var steps = [
      {t:"Create your account", s:"You are signed in, and your workspace is private — no other user can see your projects or data.",
       done:!!currentUser},
      {t:"Add your first project", s:"Give your product a name and a one-line description. It appears on Home, Projects, Launch and Insights.",
       done:projects.length > 0, act:"add", label:"Add project"},
      {t:"Connect GitHub", s:"Repository access is asked for only in this step, on GitHub's own consent screen. DevDeck never sees your GitHub password, and you can revoke access anytime in your GitHub settings.",
       done:githubConnected, act:"connect",
       label:githubNeedsReconnect() ? "Reconnect GitHub" : "Connect GitHub"},
      {t:"Link a repository to your project", s:"One real, verified repository per product, so every launch publishes to the right place.",
       done:anyRepo, act:"launch", label:"Open Launch"},
      {t:"Work through the launch checklist", s:"Landing page, download button, privacy page, onboarding, link preview, sitemap, favicon and a real-phone test.",
       done:anyChecklist, act:"launch", label:"Open Launch"},
      {t:"Launch your first release", s:"Confirm the version, release notes and optional APK file in the Launch tab. DevDeck publishes a real GitHub release and the changelog updates itself.",
       done:anyLive, act:"launch", label:"Open Launch"},
      {t:"Check Insights", s:"Versions, checklist progress and open work — measured from your own products, never invented.",
       done:projects.length > 0, act:"insights", label:"Open Insights"}
    ];
    var doneCount = steps.filter(function(s){ return s.done; }).length;
    document.getElementById("ob-count").textContent = doneCount + " of " + steps.length + " done";
    document.getElementById("ob-bar").style.width = Math.round(doneCount / steps.length * 100) + "%";
    document.getElementById("ob-steps").innerHTML = steps.map(function(s, i){
      return '<div class="ob-step' + (s.done ? " done" : "") + '">' +
        '<span class="box"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 12.5 5 5 10-11"/></svg></span>' +
        '<div style="min-width:0"><div class="t">' + (i + 1) + '. ' + esc(s.t) + '</div><div class="s">' + esc(s.s) + '</div></div>' +
        '<span class="right">' + (s.done
          ? '<span class="status live"><span class="dot"></span>Done</span>'
          : (s.act ? '<button type="button" class="btn small primary" data-ob-act="' + i + '">' + esc(s.label) + '</button>' : '')) +
        '</span></div>';
    }).join("");
    document.querySelectorAll("[data-ob-act]").forEach(function(b){
      b.addEventListener("click", function(){
        var s = steps[Number(b.dataset.obAct)];
        if(!s) return;
        if(s.act === "add") openAddProject();
        else if(s.act === "connect") openGitHub("onboarding");
        else go(s.act);
      });
    });
  }

  /* ---------- Keyboard ---------- */
  document.addEventListener("keydown", function(e){
    if(e.key === "Escape"){ closeModals(); closeDrawer(); setProfileMenu(false); return; }
    if(document.body.classList.contains("logged-out")) return;
    if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k"){
      e.preventDefault();
      document.getElementById("searchbox").focus();
      return;
    }
    var tag = (e.target && e.target.tagName) || "";
    if(tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.ctrlKey || e.metaKey || e.altKey) return;
    if(document.querySelector(".modal.on")) return;
    if(e.key === "n" || e.key === "N"){ openAddProject(); return; }
    if(e.key === "?"){ go("help"); return; }
    var hit = NAV.filter(function(n){ return n.key === e.key; })[0];
    if(hit) go(hit.id);
  });


  /* ---------- Login (real email code + Google + GitHub) ----------
     Sign-in is a real 6-digit code emailed to the user, or Google,
     or GitHub. Name and phone are required for the email code.
     Google and GitHub sign-in ask for a phone once if the account
     has none saved, before the workspace opens or sync starts.
     GitHub sign-in asks only for identity scopes; repository
     access is the separate Connect GitHub step. Your workspace
     follows your account: signing in again restores your projects
     and data, and no other user can see them. */
  var auth = (window.TechXAuth && TechXAuth.create)
    ? TechXAuth.create({
        projectUrl: "https://bsszivjcccknkutkeoau.supabase.co",
        publishableKey: "sb_publishable_nai9TbGZrLz_az-K4Xc2bA_h_FGR1Oh",
        storageKey: "techx.auth.session.devdeck.v1",
      })
    : null;
  var currentUser = null;
  var pendingLogin = null;
  // Phone privacy: delete any number an older version saved on
  // this device and always open with empty phone fields, so a
  // signed-out open can never reveal the number.
  try {
    localStorage.removeItem("techx.profile.name");
    localStorage.removeItem("techx.profile.email");
    localStorage.removeItem("techx.profile.phone");
    localStorage.removeItem("techx.profile.phoneEmail");
  } catch(e){}
  document.getElementById("login-name").value = "";
  document.getElementById("login-email").value = "";
  document.getElementById("login-phone").value = "";
  document.getElementById("gate-phone").value = "";
  var otpTimer = null, otpExpiryLeft = 300, otpResendLeft = 0;
  var stopSync = null;

  function setLoginError(id, msg){
    var el = document.getElementById(id);
    el.textContent = msg || "";
    el.classList.toggle("on", !!msg);
  }
  function showLoginStep(step){
    document.getElementById("login-step1").style.display = step === 1 ? "" : "none";
    document.getElementById("login-step2").style.display = step === 2 ? "" : "none";
    document.getElementById("login-step3").style.display = step === 3 ? "" : "none";
  }
  /* Phone is required for every account. Accept an Indian 10-digit
     mobile, with +91, 91 or 0 in front; store it as +91XXXXXXXXXX. */
  function normalizePhone(raw){
    var v = String(raw || "").replace(/[\s\-()]/g, "");
    var m = v.match(/^(?:\+91|91|0)?([6-9]\d{9})$/);
    return m ? "+91" + m[1] : "";
  }
  function stopOtpTimer(){ if(otpTimer){ clearInterval(otpTimer); otpTimer = null; } }
  function fmtClock(sec){
    var m = Math.floor(sec / 60), r = sec % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
  }
  function startOtpTimers(){
    stopOtpTimer();
    otpExpiryLeft = 300; otpResendLeft = 30;
    var expiryEl = document.getElementById("otp-expiry");
    var resendBtn = document.getElementById("otp-resend");
    function paint(){
      expiryEl.textContent = otpExpiryLeft > 0
        ? "Code expires in " + fmtClock(otpExpiryLeft)
        : "This code has expired — resend a new one.";
      resendBtn.disabled = otpResendLeft > 0;
      resendBtn.textContent = otpResendLeft > 0
        ? "Resend code in " + otpResendLeft + "s"
        : "Resend code";
    }
    paint();
    otpTimer = setInterval(function(){
      if(otpExpiryLeft > 0) otpExpiryLeft--;
      if(otpResendLeft > 0) otpResendLeft--;
      paint();
      if(otpExpiryLeft <= 0 && otpResendLeft <= 0) stopOtpTimer();
    }, 1000);
  }
  function otpInputs(){ return Array.prototype.slice.call(document.querySelectorAll("#otp-row input")); }
  function clearOtp(){
    otpInputs().forEach(function(i){ i.value = ""; i.classList.remove("invalid"); });
    setLoginError("otp-error", "");
  }
  function setBusy(btn, busy, label){
    if(!btn) return;
    btn.disabled = !!busy;
    if(busy) btn.innerHTML = '<span class="spin"></span> ' + label;
    else btn.textContent = label;
  }
  function authErrorMessage(err, fallback){
    if(err && err.message) return err.message;
    return fallback;
  }

  document.getElementById("login-form").addEventListener("submit", function(e){
    e.preventDefault();
    var nameEl = document.getElementById("login-name");
    var emailEl = document.getElementById("login-email");
    var phoneEl = document.getElementById("login-phone");
    var name = nameEl.value.trim(), email = emailEl.value.trim(), phone = phoneEl.value.trim();
    [nameEl, emailEl, phoneEl].forEach(function(i){ i.classList.remove("invalid"); });
    if(!name){
      nameEl.classList.add("invalid"); nameEl.focus();
      setLoginError("login-error", "Please enter your name.");
      return;
    }
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
      emailEl.classList.add("invalid"); emailEl.focus();
      setLoginError("login-error", "Please enter a valid email address, like you@example.com.");
      return;
    }
    phone = normalizePhone(phone);
    if(!phone){
      phoneEl.classList.add("invalid"); phoneEl.focus();
      setLoginError("login-error", "Please enter your 10-digit mobile number. A phone number is required for your account.");
      return;
    }
    phoneEl.value = "";
    if(!auth){
      setLoginError("login-error", "Sign-in is unavailable right now. Please try again in a moment.");
      return;
    }
    setLoginError("login-error", "");
    var btn = document.getElementById("send-otp-btn");
    setBusy(btn, true, "Sending code…");
    auth.sendOtp(email).then(function(){
      setBusy(btn, false, "Send OTP");
      pendingLogin = {name:name, email:email, phone:phone, via:"email"};
      document.getElementById("otp-sub").textContent =
        "We sent a 6-digit code to " + email + ". It expires in 5 minutes.";
      showLoginStep(2);
      clearOtp();
      startOtpTimers();
      setTimeout(function(){ otpInputs()[0].focus(); }, 50);
    }, function(err){
      setBusy(btn, false, "Send OTP");
      setLoginError("login-error", authErrorMessage(err,
        "We could not send the code. Check your email address and try again."));
    });
  });

  otpInputs().forEach(function(input, idx, all){
    input.addEventListener("input", function(){
      input.value = input.value.replace(/\D/g, "").slice(-1);
      input.classList.remove("invalid");
      setLoginError("otp-error", "");
      if(input.value && idx < all.length - 1) all[idx + 1].focus();
    });
    input.addEventListener("keydown", function(e){
      if(e.key === "Backspace" && !input.value && idx > 0){
        all[idx - 1].focus();
        all[idx - 1].value = "";
      }
      if(e.key === "ArrowLeft" && idx > 0) all[idx - 1].focus();
      if(e.key === "ArrowRight" && idx < all.length - 1) all[idx + 1].focus();
    });
    input.addEventListener("paste", function(e){
      e.preventDefault();
      var text = ((e.clipboardData || window.clipboardData).getData("text") || "").replace(/\D/g, "").slice(0, 6);
      text.split("").forEach(function(ch, i){ if(all[i]) all[i].value = ch; });
      var next = Math.min(text.length, all.length - 1);
      all[next].focus();
    });
  });

  document.getElementById("otp-back").addEventListener("click", function(){
    stopOtpTimer();
    showLoginStep(1);
    setTimeout(function(){ document.getElementById("login-name").focus(); }, 50);
  });
  document.getElementById("otp-resend").addEventListener("click", function(){
    if(!pendingLogin || !auth) return;
    var btn = this;
    btn.disabled = true;
    auth.sendOtp(pendingLogin.email).then(function(){
      clearOtp();
      startOtpTimers();
      toast("A new code was sent to " + pendingLogin.email + ".");
      otpInputs()[0].focus();
    }, function(err){
      btn.disabled = false;
      setLoginError("otp-error", authErrorMessage(err,
        "We could not resend the code. Please wait a moment and try again."));
    });
  });
  document.getElementById("otp-form").addEventListener("submit", function(e){
    e.preventDefault();
    if(!pendingLogin || !auth) return;
    var code = otpInputs().map(function(i){ return i.value; }).join("");
    if(code.length < 6){
      otpInputs().forEach(function(i){ if(!i.value) i.classList.add("invalid"); });
      setLoginError("otp-error", "Enter all 6 digits of the code.");
      var firstEmpty = otpInputs().filter(function(i){ return !i.value; })[0];
      if(firstEmpty) firstEmpty.focus();
      return;
    }
    if(otpExpiryLeft <= 0){
      setLoginError("otp-error", "This code has expired. Resend a new code and try again.");
      return;
    }
    var btn = document.getElementById("verify-otp-btn");
    setBusy(btn, true, "Checking code…");
    auth.verifyOtp(pendingLogin.email, code).then(function(session){
      setBusy(btn, false, "Verify and continue");
      /* Name and typed phone pass only in memory to save to the
         account, never to local storage. */
      try {
        localStorage.removeItem("techx.profile.name");
        localStorage.removeItem("techx.profile.email");
        localStorage.removeItem("techx.profile.phone");
      } catch(err){}
      var typedPhone = pendingLogin.phone;
      finishLogin({
        id: session && session.user && session.user.id,
        name: pendingLogin.name,
        email: (session && session.user && session.user.email) || pendingLogin.email,
        phoneSaved: true,
        via: "email"
      }, true, typedPhone);
      pendingLogin = null;
    }, function(err){
      setBusy(btn, false, "Verify and continue");
      otpInputs().forEach(function(i){ i.classList.add("invalid"); });
      setLoginError("otp-error", authErrorMessage(err,
        "That code did not work. Check the code and try again."));
    });
  });

  document.getElementById("google-login-btn").addEventListener("click", function(){
    if(!auth || !auth.signInWithGoogle){
      setLoginError("login-error", "Google sign-in is not available right now. Sign in with the 6-digit code we email you.");
      return;
    }
    setLoginError("login-error", "");
    auth.signInWithGoogle(DEVDECK_URL);
  });
  document.getElementById("github-login-btn").addEventListener("click", function(){
    if(!auth || !auth.signInWithGitHub){
      setLoginError("login-error", "GitHub sign-in is not available right now. Sign in with the 6-digit code we email you.");
      return;
    }
    setLoginError("login-error", "");
    auth.signInWithGitHub(DEVDECK_URL, "login");
  });

  function startAccountSync(phoneToSave){
    if(!auth) return;
    auth.syncProfile("devdeck", {
      name: currentUser ? currentUser.name : "",
      phone: phoneToSave || ""
    });
    if(stopSync) { try { stopSync(); } catch(e){} stopSync = null; }
    stopSync = auth.startDataSync("devdeck");
  }
  var pendingGateUser = null, pendingGateFresh = false;
  var pendingGithubToast = null;
  /* No workspace and no sync until the account has a valid phone.
     A phone already saved on the account passes straight through. */
  function requirePhoneThen(user, fresh){
    if(!user) return;
    try { localStorage.removeItem("techx.profile.phone"); } catch(e){}
    if(user.phoneSaved){ finishLogin(user, fresh); return; }
    if(auth && auth.getProfile){
      auth.getProfile("devdeck").then(function(profile){
        var saved = profile ? normalizePhone(profile.phone) : "";
        if(saved){
          // Saved on the account: pass silently, keep no digits.
          user.phoneSaved = true;
          try {
            localStorage.removeItem("techx.profile.phone");
            if(user.id) localStorage.setItem("techx.profile.owner", user.id);
          } catch(e){}
          finishLogin(user, fresh);
          return;
        }
        pendingGateUser = user; pendingGateFresh = !!fresh;
        showLoginStep(3);
        setTimeout(function(){ document.getElementById("gate-phone").focus(); }, 50);
      });
      return;
    }
    pendingGateUser = user; pendingGateFresh = !!fresh;
    showLoginStep(3);
  }
  document.getElementById("phone-form").addEventListener("submit", function(e){
    e.preventDefault();
    var phoneEl = document.getElementById("gate-phone");
    var phone = normalizePhone(phoneEl.value);
    phoneEl.classList.remove("invalid");
    if(!phone){
      phoneEl.classList.add("invalid"); phoneEl.focus();
      setLoginError("phone-error", "Please enter your 10-digit mobile number. A phone number is required for your account.");
      return;
    }
    if(!pendingGateUser){ showLoginStep(1); return; }
    setLoginError("phone-error", "");
    var user = pendingGateUser, fresh = pendingGateFresh;
    pendingGateUser = null;
    user.phoneSaved = true;
    phoneEl.value = "";
    try {
      localStorage.removeItem("techx.profile.name");
      localStorage.removeItem("techx.profile.email");
      localStorage.removeItem("techx.profile.phone");
      if(user.id) localStorage.setItem("techx.profile.owner", user.id);
    } catch(err){}
    /* finishLogin syncs the profile, saving this phone to the account. */
    finishLogin(user, fresh, phone);
  });
  document.getElementById("phone-signout").addEventListener("click", function(){
    pendingGateUser = null;
    if(auth) auth.signOut();
    showLoginStep(1);
  });
  function finishLogin(user, fresh, phoneToSave){
    if(!user) return;
    currentUser = user;
    /* Same-device guard: if the workspace kept on this device belongs
       to a different account, never show it to this user — start from
       their own account data instead. */
    try {
      var owner = localStorage.getItem("techx.sync.devdeck.owner");
      if(owner && user.id && owner !== user.id){
        localStorage.removeItem(STATE_KEY);
      }
      if(user.id) localStorage.setItem("techx.profile.owner", user.id);
    } catch(e){}
    loadWorkspace();
    refreshGithubState();
    document.getElementById("searchbox").value = "";
    stopOtpTimer();
    document.getElementById("profile-name").textContent = user.name;
    document.getElementById("profile-email").textContent = user.email;
    var avatar = document.getElementById("avatar-btn");
    avatar.textContent = (user.name.charAt(0) || "D").toUpperCase();
    avatar.title = user.name;
    document.body.classList.remove("logged-out");
    renderAll();
    go(restoreModule());
    startAccountSync(phoneToSave);
    /* If the account already has a saved name/phone, prefer it. */
    if(auth && auth.getProfile){
      auth.getProfile("devdeck").then(function(profile){
        if(!profile || !currentUser) return;
        if(profile.name && profile.name !== currentUser.name){
          currentUser.name = profile.name;
          document.getElementById("profile-name").textContent = profile.name;
          avatar.textContent = (profile.name.charAt(0) || "D").toUpperCase();
          avatar.title = profile.name;
          try { localStorage.removeItem("techx.profile.name"); } catch(e){}
        }
        if(profile.phone && !currentUser.phoneSaved){
          currentUser.phoneSaved = true;
          document.getElementById("profile-email").textContent =
            currentUser.email;
          try { localStorage.removeItem("techx.profile.phone"); } catch(e){}
        }
        renderAccount();
      });
    }
    if(pendingGithubToast){
      var ghMsg = pendingGithubToast;
      pendingGithubToast = null;
      toast(ghMsg);
    } else if(fresh){
      toast("Welcome, " + user.name + ". This is your own private workspace — no other user can see your projects or data.");
    }
  }

  /* Profile menu + logout */
  var profileMenu = document.getElementById("profile-menu");
  var avatarBtn = document.getElementById("avatar-btn");
  function setProfileMenu(open){
    profileMenu.classList.toggle("on", open);
    avatarBtn.setAttribute("aria-expanded", open ? "true" : "false");
  }
  avatarBtn.addEventListener("click", function(e){
    e.stopPropagation();
    setProfileMenu(!profileMenu.classList.contains("on"));
  });
  document.addEventListener("click", function(e){
    if(profileMenu.classList.contains("on") && !profileMenu.contains(e.target)) setProfileMenu(false);
  });
  function doLogout(msg){
    currentUser = null; pendingLogin = null; pendingGithubToast = null;
    githubConnected = false; githubHasToken = false;
    if(stopSync){ try { stopSync(); } catch(e){} stopSync = null; }
    clearWorkspace();
    if(auth) auth.signOut();
    document.getElementById("profile-name").textContent = "—";
    document.getElementById("profile-email").textContent = "";
    document.getElementById("avatar-btn").textContent = "?";
    document.getElementById("searchbox").value = "";
    document.getElementById("login-name").value = "";
    document.getElementById("login-email").value = "";
    document.getElementById("login-phone").value = "";
    document.getElementById("gate-phone").value = "";
    try {
      localStorage.removeItem("techx.profile.name");
      localStorage.removeItem("techx.profile.email");
      localStorage.removeItem("techx.profile.phone");
      localStorage.removeItem("techx.profile.phoneEmail");
    } catch(e){}
    stopOtpTimer();
    setProfileMenu(false);
    closeModals(); closeDrawer();
    showLoginStep(1);
    clearOtp();
    setLoginError("login-error", "");
    renderAll();
    go("home");
    document.body.classList.add("logged-out");
    window.scrollTo({top:0});
    toast(msg || "Logged out. Your workspace is private — no other user can see your projects or data.");
  }
  document.getElementById("logout-btn").addEventListener("click", function(){ doLogout(); });
  document.getElementById("acct-logout-btn").addEventListener("click", function(){ doLogout(); });
  document.querySelectorAll("[data-menu-goto]").forEach(function(b){
    b.addEventListener("click", function(){
      setProfileMenu(false);
      go(b.dataset.menuGoto);
    });
  });

  /* ---------- Init: restore the session, or show sign-in ---------- */
  renderAll();
  go(restoreModule(), true);
  if(auth){
    var oauthErrorMessage = null;
    auth.consumeOAuthReturn().then(function(result){
      if(result && result.error){
        try { history.replaceState(null, "", location.pathname + location.search + "#" + restoreModule()); } catch(e){}
        oauthErrorMessage = result.intent === "github-connect"
          ? "GitHub connection did not complete. Nothing was changed — you can try connecting again from the GitHub tab."
          : result.intent === "github-login"
            ? "GitHub sign-in did not complete. Please try again, or sign in with the 6-digit code we email you."
            : "Google sign-in did not complete. Please try again, or sign in with the 6-digit code we email you.";
        return auth.getValidSession();
      }
      if(result && result.session){
        try { history.replaceState(null, "", location.pathname + location.search + "#" + restoreModule()); } catch(e){}
        if(result.accountMismatch){
          /* A connect round-trip landed in a different account.
             Refuse the switch: sign that session out and ask the
             user to sign in with their original method. The
             provider token was already discarded in auth.js. */
          return auth.signOut().then(function(){
            setLoginError("login-error",
              "That GitHub account belongs to a different DevDeck account, so GitHub was not connected and no workspace was changed. Sign in with your original method, then connect GitHub again.");
            return null;
          });
        }
        var u = result.session.user || {};
        var via = result.intent === "google-login" ? "google"
          : result.intent === "github-login" ? "github"
          : (u.provider === "google" || u.provider === "github"
              ? u.provider : "email");
        /* Name from the provider profile for a fresh sign-in; a
           connect return keeps the signed-in account's name from
           memory. Name is never read from or written to storage. */
        var displayName = result.intent === "github-connect" &&
            currentUser && currentUser.name
          ? currentUser.name
          : (u.name || u.userName ||
             String(u.email || "DevDeck user").split("@")[0]);
        try {
          localStorage.removeItem("techx.profile.name");
          localStorage.removeItem("techx.profile.email");
          if(u.id) localStorage.setItem("techx.profile.owner", u.id);
        } catch(e){}
        if(result.intent === "github-connect"){
          refreshGithubState();
          pendingGithubToast = githubConnected
            ? "GitHub connected. Link a repository in the GitHub tab, then launch from the Launch tab to publish a real release."
            : "GitHub sign-in finished, but no repository connection was returned. Press Connect GitHub to try again.";
        }
        /* Same phone-mandatory gate as every other sign-in: no
           workspace and no sync until the account has a phone. */
        requirePhoneThen({ id: u.id, name: displayName, email: u.email || "",
                      phoneSaved: false, via: via,
                      providers: u.providers || [] },
                    result.intent !== "github-connect");
        return null;
      }
      return auth.getValidSession();
    }).then(function(session){
      if(session && session.user &&
         !(session.user.providers && session.user.providers.length) &&
         auth.refreshUser){
        return auth.refreshUser();
      }
      return session;
    }).then(function(session){
      if(session && session.user){
        try {
          localStorage.removeItem("techx.profile.name");
          localStorage.removeItem("techx.profile.email");
          localStorage.removeItem("techx.profile.phone");
        } catch(e){}
        var provider = session.user.provider;
        requirePhoneThen({
          id: session.user.id,
          name: session.user.name || session.user.userName ||
            String(session.user.email || "DevDeck user").split("@")[0],
          email: session.user.email || "",
          phoneSaved: false,
          via: (provider === "google" || provider === "github")
            ? provider : "email",
          providers: session.user.providers || []
        }, false);
        if(oauthErrorMessage) toast(oauthErrorMessage);
      } else if(oauthErrorMessage){
        setLoginError("login-error", oauthErrorMessage);
      }
    });
  }
})();
