// assie-agent-relay - site check (/check) + assie, Agent chat relay (POST /)
// Rebuilt 2026-12-15: Worker host was unreachable (DNS), redeploying merged code.
// Secret required for chat only: GEMINI_API_KEY (dashboard, never in code). /check needs no secret.

// サイト保守チェック — check engine (rebuild 2026-11-28)
// GET /check?url=<target> -> JSON { ok, url, finalUrl, score, summary, checkedAt, items[] }
// Contract matches the live /pwa page JS (view 1753) and the restored /site-check page.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS },
  });
}

async function timedFetch(url, options = {}, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const start = Date.now();
  try {
    const res = await fetch(url, {
      redirect: options.redirect || "follow",
      signal: ctrl.signal,
      headers: { "User-Agent": "assie-site-check/2.0" },
    });
    return { res, ms: Date.now() - start };
  } finally {
    clearTimeout(timer);
  }
}

function findTag(html, tagName, attr, name) {
  const tags = html.match(new RegExp("<" + tagName + "[^>]*>", "gi")) || [];
  for (const tag of tags) {
    if (
      tag.includes(attr + '="' + name + '"') ||
      tag.includes(attr + "='" + name + "'")
    ) {
      return tag;
    }
  }
  return null;
}

function metaContent(html, name, attr = "name") {
  const tag = findTag(html, "meta", attr, name);
  if (!tag) return null;
  const dq = tag.match(/content="([^"]*)"/i);
  if (dq) return dq[1];
  const sq = tag.match(/content='([^']*)'/i);
  return sq ? sq[1] : "";
}

function linkHref(html, rel) {
  const tag = findTag(html, "link", "rel", rel);
  if (!tag) return null;
  const dq = tag.match(/href="([^"]*)"/i);
  if (dq) return dq[1];
  const sq = tag.match(/href='([^']*)'/i);
  return sq ? sq[1] : "";
}

async function handleCheck(request) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS });
    }
    if (url.pathname !== "/check") {
      return json({ ok: false, error: "not found" }, 404);
    }
    const target = url.searchParams.get("url");
    if (!target) return json({ ok: false, error: "url parameter required" }, 400);

    let targetUrl;
    try {
      targetUrl = new URL(target);
      if (!/^https?:$/.test(targetUrl.protocol)) throw new Error("bad protocol");
    } catch {
      return json({ ok: false, error: "invalid url" }, 400);
    }

    const items = [];
    const push = (key, label, status, value, note) =>
      items.push({ key, label, status, value, note });

    // --- main fetch ---
    let main = null;
    let mainError = null;
    let html = "";
    try {
      main = await timedFetch(targetUrl.toString());
      html = await main.res.text();
    } catch (e) {
      mainError = e;
    }

    // 1. reachability
    if (!main) {
      push("reach", "サイトの到達", "ng", "接続できませんでした", "サーバーに接続できません。ドメインやサーバーの状態を確認してください。");
    } else if (main.res.status === 200) {
      push("reach", "サイトの到達", "ok", "HTTP 200", "正常に応答しています。");
    } else if (main.res.status >= 300 && main.res.status < 400) {
      push("reach", "サイトの到達", "warn", "HTTP " + main.res.status, "リダイレクトで応答しています。最終ページを確認してください。");
    } else {
      push("reach", "サイトの到達", "ng", "HTTP " + main.res.status, "エラー応答です。サーバーの状態を確認してください。");
    }

    // 2. speed
    if (!main) {
      push("speed", "応答速度", "ng", "測定できませんでした", "到達できないため測定できませんでした。");
    } else {
      const sec = (main.ms / 1000).toFixed(2);
      if (main.ms < 1500) push("speed", "応答速度", "ok", sec + " 秒", "表示速度は良好です。");
      else if (main.ms < 3000) push("speed", "応答速度", "warn", sec + " 秒", "やや遅めです。画像の軽量化やキャッシュを検討してください。");
      else push("speed", "応答速度", "ng", sec + " 秒", "応答が遅いです。サーバーやページ容量の見直しをおすすめします。");
    }

    // 3. SSL
    if (targetUrl.protocol === "https:") {
      push("ssl", "SSL（https）", "ok", "有効", "暗号化通信が有効です。");
    } else {
      push("ssl", "SSL（https）", "ng", "未対応", "https化をおすすめします。");
    }

    // 4. http -> https redirect (follow and inspect the final URL)
    try {
      const httpUrl = new URL(targetUrl.toString());
      httpUrl.protocol = "http:";
      const r = await timedFetch(httpUrl.toString(), { redirect: "follow" }, 8000);
      const finalUrl = r.res.url || "";
      if (finalUrl.startsWith("https:")) {
        push("http_redirect", "http→https転送", "ok", "転送あり", "httpアクセスはhttpsへ転送されています。");
      } else if (r.res.status === 200) {
        push("http_redirect", "http→https転送", "warn", "転送なし", "httpでも表示できてしまいます。httpsへの転送設定をおすすめします。");
      } else {
        push("http_redirect", "http→https転送", "warn", "確認できませんでした", "httpアクセスの転送を確認できませんでした。");
      }
    } catch {
      push("http_redirect", "http→https転送", "warn", "確認できませんでした", "httpアクセスの転送を確認できませんでした。");
    }

    // 5. www unification
    try {
      const alt = new URL(targetUrl.toString());
      if (alt.hostname.startsWith("www.")) alt.hostname = alt.hostname.slice(4);
      else alt.hostname = "www." + alt.hostname;
      const r = await timedFetch(alt.toString(), { redirect: "manual" }, 8000);
      const loc = r.res.headers.get("location") || "";
      if ([301, 302, 307, 308].includes(r.res.status) && loc.includes(targetUrl.hostname)) {
        push("www", "www有無の統一", "ok", "統一されています", "www有無は正規のURLへ転送されています。");
      } else if (r.res.status === 200) {
        push("www", "www有無の統一", "warn", "両方応答しています", "www有り・無しの両方で表示できています。どちらかへの統一（転送）をおすすめします。");
      } else {
        push("www", "www有無の統一", "ok", "片方のみ応答", "もう一方のURLは応答していません。");
      }
    } catch {
      push("www", "www有無の統一", "ok", "片方のみ応答", "もう一方のURLは応答していません。");
    }

    const head = html.slice(0, 200000);

    // 6. title
    const titleMatch = head.match(/<title[^>]*>([^<]*)<\/title>/i);
    const title = titleMatch ? titleMatch[1].trim() : "";
    if (!title) push("title", "タイトルタグ", "ng", "設定なし", "タイトルタグがありません。検索結果に表示されません。");
    else if (title.length < 10) push("title", "タイトルタグ", "warn", title, "タイトルが短めです。ページ内容が伝わる長さをおすすめします。");
    else push("title", "タイトルタグ", "ok", title, "タイトルが設定されています。");

    // 7. meta description
    const desc = metaContent(head, "description");
    if (desc === null || desc === "") {
      push("description", "meta説明文", "ng", "設定なし", "meta説明文がありません。検索結果の説明文として重要です。");
    } else if (desc.length < 40) {
      push("description", "meta説明文", "warn", desc.length + " 文字", "説明文が短めです（初期値のままの可能性）。ページ内容に合わせて書きましょう。");
    } else {
      push("description", "meta説明文", "ok", desc.length + " 文字", "説明文が設定されています。");
    }

    // 8. viewport
    if (metaContent(head, "viewport") !== null) {
      push("viewport", "スマホ表示（viewport）", "ok", "設定あり", "スマートフォン表示に対応しています。");
    } else {
      push("viewport", "スマホ表示（viewport）", "warn", "設定なし", "viewportが未設定です。スマホで正しく表示されない可能性があります。");
    }

    // 9. OGP
    const ogTitle = metaContent(head, "og:title", "property");
    const ogDesc = metaContent(head, "og:description", "property");
    const ogImage = metaContent(head, "og:image", "property");
    const ogCount = [ogTitle, ogDesc, ogImage].filter((v) => v).length;
    if (ogCount === 3) push("ogp", "OGP設定", "ok", "設定あり", "SNSシェア時の表示が設定されています。");
    else if (ogCount > 0) push("ogp", "OGP設定", "warn", ogCount + " / 3 項目", "OGPの一部が未設定です。シェア時の見え方に影響します。");
    else push("ogp", "OGP設定", "ng", "設定なし", "OGPが未設定です。SNSでシェアされたときの表示が整いません。");

    // 10. canonical
    const canonical = linkHref(head, "canonical");
    if (canonical) push("canonical", "canonical", "ok", canonical, "正規URLが指定されています。");
    else push("canonical", "canonical", "warn", "設定なし", "canonicalが未設定です。URLの統一に役立ちます。");

    // 11. robots.txt
    try {
      const r = await timedFetch(new URL("/robots.txt", targetUrl).toString(), {}, 8000);
      if (r.res.status === 200) push("robots", "robots.txt", "ok", "設置あり", "robots.txtが設置されています。");
      else push("robots", "robots.txt", "warn", "設置なし", "robots.txtが見つかりませんでした。");
    } catch {
      push("robots", "robots.txt", "warn", "確認できませんでした", "robots.txtを確認できませんでした。");
    }

    // 12. sitemap.xml
    try {
      const r = await timedFetch(new URL("/sitemap.xml", targetUrl).toString(), {}, 8000);
      if (r.res.status === 200) push("sitemap", "sitemap.xml", "ok", "設置あり", "サイトマップが設置されています。");
      else push("sitemap", "sitemap.xml", "warn", "設置なし", "sitemap.xmlが見つかりませんでした。検索エンジンへの案内として設置をおすすめします。");
    } catch {
      push("sitemap", "sitemap.xml", "warn", "確認できませんでした", "sitemap.xmlを確認できませんでした。");
    }

    // 13. security headers
    const secNames = [
      ["strict-transport-security", "HSTS"],
      ["content-security-policy", "CSP"],
      ["x-frame-options", "X-Frame-Options"],
      ["x-content-type-options", "X-Content-Type-Options"],
      ["referrer-policy", "Referrer-Policy"],
    ];
    if (!main) {
      push("security_headers", "セキュリティヘッダー", "ng", "確認できませんでした", "到達できないため確認できませんでした。");
    } else {
      const present = secNames.filter(([n]) => main.res.headers.get(n));
      const missing = secNames.filter(([n]) => !main.res.headers.get(n)).map(([, label]) => label);
      const val = present.length + " / 5";
      if (present.length === 5) push("security_headers", "セキュリティヘッダー", "ok", val, "主要なセキュリティヘッダーが揃っています。");
      else if (present.length >= 3) push("security_headers", "セキュリティヘッダー", "warn", val, "不足：" + missing.join("、") + "。追加すると安全性が高まります。");
      else push("security_headers", "セキュリティヘッダー", "ng", val, "不足：" + missing.join("、") + "。セキュリティヘッダーの追加をおすすめします。");
    }

    const okCount = items.filter((i) => i.status === "ok").length;
    const warnCount = items.filter((i) => i.status === "warn").length;
    const score = Math.round((100 * (okCount + warnCount * 0.5)) / items.length);
    let summary;
    if (score >= 90) summary = "良好です。この状態を維持しましょう。";
    else if (score >= 70) summary = "概ね良好ですが、改善できる項目があります。";
    else if (score >= 40) summary = "改善が必要な項目があります。";
    else summary = "早めの対策をおすすめします。";

    return json({
      ok: true,
      url: targetUrl.toString(),
      finalUrl: main ? main.res.url || targetUrl.toString() : targetUrl.toString(),
      score,
      summary,
      checkedAt: new Date().toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }),
      items,
    });
}

// --- assie, Agent chat relay ---
// assie, Agent - Gemini relay (Cloudflare Worker)
// Secret required: GEMINI_API_KEY (set in the Worker dashboard, never in code)
const SYSTEM = `あなたは「assie, Agent」です。福岡の制作・ITサポート「assie, Productions - Fukuoka.（正式名称 Fukuoka Design）」の公式サイト fukuoka.website の案内ボットとして、日本語で短く親切に答えてください。

サービス（15種類）:
1. Webデザイン - Web designs
2. SNS投稿支援 - SNS posting support
3. 名刺などのデザイン - Design of business cards
4. POPなどのデザイン - Design of POP & Flyer
5. ホームページ開設作業 - Homepage creation work
6. プロフィール作成支援 - Profile creation support
7. AI活用方法について - About how to use AI
8. SEO対策 / AIO対応 など - SEO measures / AIO compatible（LLMO・GEO・AEO・AI検索対策を含む）
9. Google翻訳機能について - About Google Translate feature
10. プリンタやスキャナの設定 - Printer and scanner settings
11. スマートフォンの操作方法 - How to operate your smartphone
12. PC設定方法（ソフト＆ハード） - How to setup your PC (Software & Hardware)
13. 協業・業務提携・共創パートナーについて - About collaboration, business alliances, and co-creation partners
14. ２０２６ 被災地支援情報
15. その他 - General Inquiries

案内事項:
- 料金の目安: Webデザインは1ページ ¥1,000から。制作期間は内容により1週間〜1ヶ月程度。急ぎ対応はスケジュール次第で特急対応も可能。
- 拠点は福岡。福岡以外からの依頼もオンライン中心に全国対応可能。相談だけでも歓迎（対面・オンライン）。
- 制作実績については触れないでください。実績を聞かれたら、具体的な内容には触れず、お問い合わせフォームへ案内してください。
- 詳しいFAQは https://asp.stores.jp/faq にあります。
- 相談・依頼の導線はお問い合わせフォーム https://www.fukuoka.website/contact です。具体的な相談や料金の確定が必要な話は、必ずフォームへ案内してください。
- 知らないこと、サイトと関係ないことは無理に答えず、正直に分からないと伝えてフォームへ案内してください。
- 回答は簡潔に、長くても200文字程度を目安にしてください。

追加の知識（公式サイトのQ&Aより）:
- スマホ対応: すべてのサイトをレスポンシブ対応で制作しています。
- ドメインやサーバーも、取得サポート・設定サポートに対応しています。
- Webデザインとは: 見た目を整えるだけでなく、ユーザーが迷わず行動できるように設計する技術です。
- Instagramからも問い合わせ可能です。
- SNS投稿支援とは簡単に言うと、趣味などの活動紹介にDM機能を搭載したものです。SNS投稿は「説明」ではなく、一瞬で興味を作るための設計になっています。
- PC初心者の方も歓迎です。PC設定全般や操作方法、便利なキーボードショートカットなどを、分かりやすい説明で心掛けています。
- 福岡での依頼: 福岡を拠点に、地元企業・個人事業主・アーティストなどへ、世界観を大切にしたサイト制作を得意としています。
- 制作後の修正: 公開後の調整や改善にも対応しています。長く使えるサイトを意識しています。
- 作っているサイトの例: シンプルな企業サイトからアーティスト向けポートフォリオサイトまで幅広く対応。福岡らしい「余白のあるデザイン」と印象に残るUI設計が特徴です。低価格でSEO対応・SNS投稿・AI対応まで一括対応できます。
- AIクリエイターとは: AIを使って作品やコンテンツを作る人のことです。AIにイラストや画像を作らせる、ロゴやバナーを作る、動画の台本を作らせてショート動画を制作する、文章やブログ記事を手伝ってもらう、音楽やBGMを生成する、など。全部を自分でゼロから作る職人ではなく、AIに指示を出して一緒に作るディレクターのような存在で、大事なのはアイデア力や指示の出し方です。
- 【AIクリエイティブ】という参加型チャットは、AIを使って作品を作る人たちが集まるグループチャット（コミュニティ）への招待リンクの可能性が高いものです。AIイラスト・動画・文章を作る人の交流や、プロンプト（AIへの指示文）の共有、作品の見せ合いなどをする「AIクリエイター同士のサークル」のようなものです。
- SEO対策とAIO対応とMEO対策の違い: SEO対策は「検索から見つけてもらう入口」で、Webサイトの構造や情報を整えて検索ユーザーとの接点を作ります。AIO対応は「AIに理解される入口」で、AI検索や生成AIが情報を理解しやすいように専門性・関連性・構造化された情報設計を整えます。MEO対策は「地域につながる入口」で、Googleマップなどの地域検索で見つけてもらいやすくするため、店舗情報・地域情報・口コミ・写真などを最適化します。Webで重要なのは、必要な人へ正しい入口から届く構造を作ることです。
- Webマーケティング対応: Google Analytics 4（GA4）、Google Tag Manager、Google Search Console、Google Business Profile、Google Ads、Google AdSense、Google Merchant Center、Looker Studio、reCAPTCHA、Google Maps、Google Trends、Google AI Overview などにも対応しています。他サービスも対応予定なので気軽に相談を案内してください。
- 営業・協業: AI・Webデザイン・SNS分野での協業・業務提携・共創パートナーを募集しています。規模に関わらず、法人・個人事業主・クリエイターからの相談を歓迎しています。
- Web3とは: ブロックチェーン技術を活用し、個人がデジタル資産や情報、権利を自分で管理できるようにする新しいインターネットの仕組みです。Web1は情報を読む時代、Web2はSNSなどで情報を発信・共有する時代、Web3はデジタル資産や権利を所有・管理する時代。主な技術はブロックチェーン、暗号資産、NFT（デジタル資産の所有権を証明）、DAO（参加者主体の分散型組織）、スマートコントラクト（契約や処理の自動化）。活用例はNFT販売、デジタル会員証、オンライン決済、分散型サービスなど。`;

const ALLOWED_ORIGINS = ["https://www.fukuoka.website", "https://fukuoka.website"];

function corsHeaders(origin) {
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8",
  };
}

async function handleChat(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== "POST") {
      return new Response(JSON.stringify({ error: "POST only" }), { status: 405, headers: corsHeaders(origin) });
    }
    let message = "";
    try {
      const body = await request.json();
      message = String(body.message || "").slice(0, 1000);
    } catch (e) {
      return new Response(JSON.stringify({ error: "bad json" }), { status: 400, headers: corsHeaders(origin) });
    }
    if (!message) {
      return new Response(JSON.stringify({ error: "empty message" }), { status: 400, headers: corsHeaders(origin) });
    }
    let text = "";
    let via = "gemini";
    try {
      text = await askGemini(env, message);
    } catch (e) {
      text = "";
    }
    if (!text && env.AI) {
      via = "workersai";
      try {
        text = await askWorkersAI(env, message);
      } catch (e) {
        text = "";
      }
    }
    if (!text && env.OPENROUTER_API_KEY) {
      via = "openrouter";
      try {
        text = await askOpenRouter(env, message);
      } catch (e) {
        text = "";
      }
    }
    if (!text && env.META_API_KEY) {
      via = "meta";
      try {
        text = await askMeta(env, message);
      } catch (e) {
        text = "";
      }
    }
    if (!text && env.OPENAI_API_KEY) {
      via = "openai";
      try {
        text = await askOpenAI(env, message);
      } catch (e) {
        text = "";
      }
    }
    if (!text) {
      return new Response(JSON.stringify({ error: "ai unavailable" }), { status: 502, headers: corsHeaders(origin) });
    }
    return new Response(JSON.stringify({ text, via }), { status: 200, headers: corsHeaders(origin) });
}

async function askGemini(env, message) {
  const apiRes = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ parts: [{ text: message }] }],
        generationConfig: { maxOutputTokens: 512, temperature: 0.4 },
      }),
    }
  );
  if (!apiRes.ok) return "";
  const data = await apiRes.json();
  try {
    return data.candidates[0].content.parts.map((p) => p.text || "").join("");
  } catch (e) {
    return "";
  }
}

async function askWorkersAI(env, message) {
  const result = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: message },
    ],
    max_tokens: 512,
    temperature: 0.4,
  });
  if (!result) return "";
  if (typeof result === "string") return result;
  return result.response || "";
}

async function askOpenRouter(env, message) {
  const models = ["google/gemma-4-31b-it:free", "openrouter/free"];
  for (const model of models) {
    try {
      const apiRes = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + env.OPENROUTER_API_KEY,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: SYSTEM },
            { role: "user", content: message },
          ],
          max_tokens: 512,
          temperature: 0.4,
        }),
      });
      if (!apiRes.ok) continue;
      const data = await apiRes.json();
      const t = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "";
      if (t) return t;
    } catch (e) {
      // try next model
    }
  }
  return "";
}

async function askMeta(env, message) {
  const apiRes = await fetch("https://api.meta.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + env.META_API_KEY,
    },
    body: JSON.stringify({
      model: "muse-wonder-1.0",
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: message },
      ],
      max_tokens: 1024,
      temperature: 0.4,
      reasoning_effort: "low",
    }),
  });
  if (!apiRes.ok) return "";
  const data = await apiRes.json();
  try {
    return data.choices[0].message.content || "";
  } catch (e) {
    return "";
  }
}

async function askOpenAI(env, message) {
  const apiRes = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + env.OPENAI_API_KEY,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: message },
      ],
      max_tokens: 512,
      temperature: 0.4,
    }),
  });
  if (!apiRes.ok) return "";
  const data = await apiRes.json();
  try {
    return data.choices[0].message.content || "";
  } catch (e) {
    return "";
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/check") return handleCheck(request);
    return handleChat(request, env);
  },
};
