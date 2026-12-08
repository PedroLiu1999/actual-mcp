#!/usr/bin/env node
/**
 * Build static documentation HTML pages under site/docs/ from wiki/*.md.
 * Zero external dependencies — runs on Node >= 22.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const WIKI_DIR = path.join(ROOT_DIR, "wiki");
const OUT_DIR = path.join(ROOT_DIR, "site", "docs");

const PAGES = [
  {
    source: "Home.md",
    slug: "index.html",
    title: "Documentation Home",
    group: "Getting Started",
    description: "Complete setup guides, configuration reference, MCP tools reference, and troubleshooting for actual-mcp.",
  },
  {
    source: "Quick-Start-Docker-VPS.md",
    slug: "quick-start-docker-vps.html",
    title: "Quick Start: Docker / VPS",
    group: "Getting Started",
    description: "Deploy actual-mcp on a VPS or home server with Docker Compose, the interactive setup wizard, and Cloudflare Tunnel.",
  },
  {
    source: "Deploy-on-Vercel.md",
    slug: "deploy-on-vercel.html",
    title: "Deploy on Vercel",
    group: "Getting Started",
    description: "Deploy actual-mcp to Vercel Serverless with Upstash Redis for OAuth token storage and rate limiting.",
  },
  {
    source: "Connecting-AI-Clients.md",
    slug: "connecting-ai-clients.html",
    title: "Connecting AI Clients",
    group: "Getting Started",
    description: "Connect Claude Desktop, Cursor, Google Gemini, ChatGPT, and custom MCP clients over Streamable HTTP and OAuth 2.1.",
  },
  {
    source: "Configuration-Reference.md",
    slug: "configuration-reference.html",
    title: "Configuration Reference",
    group: "Reference",
    description: "All environment variables, defaults, and security recommendations for actual-mcp.",
  },
  {
    source: "MCP-Tools-Reference.md",
    slug: "mcp-tools-reference.html",
    title: "MCP Tools Reference",
    group: "Reference",
    description: "Detailed reference for all 20 actual-mcp tools: read tools, deep resource facades, and budget & bank sync tools.",
  },
  {
    source: "Architecture-and-Security.md",
    slug: "architecture-and-security.html",
    title: "Architecture & Security",
    group: "Deep Dive",
    description: "Streamable HTTP transport, embedded OAuth 2.1 PKCE server, single-budget FIFO mutex, and Architecture Decision Records.",
  },
  {
    source: "Troubleshooting-and-FAQ.md",
    slug: "troubleshooting-and-faq.html",
    title: "Troubleshooting & FAQ",
    group: "Deep Dive",
    description: "Common setup issues, OAuth redirect errors, Actual Budget sync debugging, and Vercel serverless tips.",
  },
];

const WIKI_LINK_MAP = new Map(
  PAGES.map((p) => [p.source.replace(/\.md$/i, ""), `./${p.slug}`]),
);

function escapeHtml(str) {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function slugify(text) {
  return text
    .toLowerCase()
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

function rewriteHref(rawHref) {
  const href = rawHref.trim();

  if (href === "https://pedroliu1999.github.io/actual-mcp/" || href === "https://pedroliu1999.github.io/actual-mcp") {
    return "../index.html";
  }

  if (href === "https://github.com/PedroLiu1999/actual-mcp/wiki" || href === "https://github.com/PedroLiu1999/actual-mcp/wiki/") {
    return "./index.html";
  }

  const wikiFullMatch = href.match(/^https:\/\/github\.com\/PedroLiu1999\/actual-mcp\/wiki\/([^#?]+)(#.*)?$/);
  if (wikiFullMatch) {
    const key = wikiFullMatch[1].replace(/\.md$/i, "");
    const mapped = WIKI_LINK_MAP.get(key);
    if (mapped) return `${mapped}${wikiFullMatch[2] ?? ""}`;
  }

  const [basePart, hashPart] = href.split("#");
  const cleanBase = basePart.replace(/^\.\//, "").replace(/\.md$/i, "");
  if (WIKI_LINK_MAP.has(cleanBase)) {
    return `${WIKI_LINK_MAP.get(cleanBase)}${hashPart ? `#${hashPart}` : ""}`;
  }

  if (/^(?:\.\.\/)?docs\//.test(href)) {
    const repoPath = href.replace(/^\.\.\//, "");
    return `https://github.com/PedroLiu1999/actual-mcp/blob/main/${repoPath}`;
  }

  return href;
}

function rewriteImgSrc(src) {
  if (src === "https://raw.githubusercontent.com/PedroLiu1999/actual-mcp/main/docs/assets/architecture.svg") {
    return "../assets/architecture.svg";
  }
  return src;
}

function isExternalHref(href) {
  return /^https?:\/\//i.test(href);
}

function renderInline(text) {
  const placeholders = [];
  const stash = (html) => {
    const token = `\u0000PH${placeholders.length}\u0000`;
    placeholders.push(html);
    return token;
  };

  // 1. Inline code spans first so inner syntax isn't parsed
  let out = text.replace(/`([^`]+)`/g, (_, code) => stash(`<code>${escapeHtml(code)}</code>`));

  // 2. Linked images: [![alt](imgSrc)](linkHref)
  out = out.replace(/\[!\[([^\]]*)\]\(([^)]+)\)\]\(([^)]+)\)/g, (_, alt, imgSrc, rawHref) => {
    const href = rewriteHref(rawHref);
    const src = rewriteImgSrc(imgSrc);
    const attrs = isExternalHref(href) ? ' target="_blank" rel="noopener noreferrer"' : "";
    return stash(
      `<a href="${escapeHtml(href)}"${attrs}><img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy"></a>`,
    );
  });

  // 3. Standalone images: ![alt](imgSrc)
  out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, imgSrc) => {
    const src = rewriteImgSrc(imgSrc);
    return stash(`<img class="docs-diagram" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy">`);
  });

  // 4. WikiLinks: [[Label|Page]] or [[Page]]
  out = out.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, first, second) => {
    const label = second ? first.trim() : first.trim();
    const target = (second ? second : first).trim();
    const href = rewriteHref(target);
    return stash(`<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`);
  });

  // 5. Standard Markdown links: [label](href)
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, rawHref) => {
    const href = rewriteHref(rawHref);
    const attrs = isExternalHref(href) ? ' target="_blank" rel="noopener noreferrer"' : "";
    // Allow inline code / bold inside link label
    const renderedLabel = escapeHtml(label)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    return stash(`<a href="${escapeHtml(href)}"${attrs}>${renderedLabel}</a>`);
  });

  // 6. Escape remaining HTML characters
  out = escapeHtml(out);

  // 7. Bold & Italic
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>");

  // 8. Restore stashed HTML tokens
  out = out.replace(/\u0000PH(\d+)\u0000/g, (_, idx) => placeholders[Number(idx)]);
  return out;
}

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);

  const cells = [];
  let current = "";
  let inCode = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "`") {
      inCode = !inCode;
      current += ch;
    } else if (ch === "\\" && trimmed[i + 1] === "|") {
      current += "|";
      i++;
    } else if (ch === "|" && !inCode) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparator(line) {
  if (!line || !line.includes("|")) return false;
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function parseAlignments(separatorLine) {
  return splitTableRow(separatorLine).map((cell) => {
    if (cell.startsWith(":") && cell.endsWith(":")) return "center";
    if (cell.endsWith(":")) return "right";
    return "left";
  });
}

function parseMarkdown(markdown) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const html = [];
  const toc = [];
  const usedIds = new Map();

  const uniqueSlug = (raw) => {
    const base = slugify(raw) || "section";
    const count = usedIds.get(base) ?? 0;
    usedIds.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (line.trim() === "") {
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = line.match(/^```([\w-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || "text";
      const codeLines = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // consume closing fence
      const rawCode = codeLines.join("\n");
      html.push(
        `<div class="docs-codeblock">` +
          `<div class="docs-codeblock-header">` +
            `<span class="docs-codeblock-lang">${escapeHtml(lang)}</span>` +
            `<button type="button" class="docs-copy-btn" data-copy-code>Copy</button>` +
          `</div>` +
          `<pre><code class="language-${escapeHtml(lang)}">${escapeHtml(rawCode)}</code></pre>` +
        `</div>`,
      );
      continue;
    }

    // Horizontal rule
    if (/^\s*---+\s*$/.test(line)) {
      html.push("<hr>");
      i++;
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,4})\s+(.+?)\s*$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const rawText = headingMatch[2];
      const id = uniqueSlug(rawText);
      const rendered = renderInline(rawText);
      if (level === 2 || level === 3) {
        toc.push({ level, id, text: rawText.replace(/`([^`]+)`/g, "$1") });
      }
      html.push(`<h${level} id="${escapeHtml(id)}">${rendered}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      html.push(`<blockquote><p>${quoteLines.map(renderInline).join("<br>")}</p></blockquote>`);
      continue;
    }

    // GFM Table
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      const alignments = parseAlignments(lines[i + 1]);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() !== "" && lines[i].includes("|")) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      const ths = headers
        .map((cell, idx) => `<th style="text-align:${alignments[idx] ?? "left"}">${renderInline(cell)}</th>`)
        .join("");
      const trs = rows
        .map(
          (row) =>
            `<tr>${headers
              .map((_, idx) => `<td style="text-align:${alignments[idx] ?? "left"}">${renderInline(row[idx] ?? "")}</td>`)
              .join("")}</tr>`,
        )
        .join("");
      html.push(
        `<div class="table-wrap"><table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`,
      );
      continue;
    }

    // Lists (unordered or ordered, including simple nested sub-items)
    const listMatch = line.match(/^(\s*)([-*]|\d+\.)\s+(.+)$/);
    if (listMatch) {
      const isOrdered = /^\d+\./.test(listMatch[2]);
      const tag = isOrdered ? "ol" : "ul";
      const items = [];

      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)([-*]|\d+\.)\s+(.+)$/);
        if (!m) break;
        const indent = m[1].length;
        if (indent >= 2 && items.length > 0) {
          // Nested sub-bullet attached to previous item
          items[items.length - 1].sub.push(m[3]);
        } else {
          const orderedNow = /^\d+\./.test(m[2]);
          if (orderedNow !== isOrdered && items.length > 0) break;
          items.push({ text: m[3], sub: [] });
        }
        i++;
        // Continuation lines indented without marker
        while (
          i < lines.length &&
          lines[i].trim() !== "" &&
          !/^(\s*)([-*]|\d+\.)\s+/.test(lines[i]) &&
          !/^(#{1,4}\s|```|>|\s*---+\s*$)/.test(lines[i]) &&
          /^\s{2,}/.test(lines[i])
        ) {
          items[items.length - 1].text += " " + lines[i].trim();
          i++;
        }
      }

      const startNum = isOrdered ? Number.parseInt(listMatch[2], 10) : 1;
      const startAttr = isOrdered && startNum > 1 ? ` start="${startNum}"` : "";
      const lis = items
        .map((item) => {
          const subHtml =
            item.sub.length > 0
              ? `<ul>${item.sub.map((s) => `<li>${renderInline(s)}</li>`).join("")}</ul>`
              : "";
          return `<li>${renderInline(item.text)}${subHtml}</li>`;
        })
        .join("");
      html.push(`<${tag}${startAttr}>${lis}</${tag}>`);
      continue;
    }

    // Paragraph (stop before blank line, heading, fence, blockquote, hr, list, or table)
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(#{1,4}\s|```|>|\s*---+\s*$)/.test(lines[i]) &&
      !/^(\s*)([-*]|\d+\.)\s+/.test(lines[i]) &&
      !(lines[i].includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    if (paraLines.length > 0) {
      html.push(`<p>${renderInline(paraLines.join(" "))}</p>`);
    }
  }

  return { contentHtml: html.join("\n"), toc };
}

function renderSidebar(currentSlug) {
  const groups = ["Getting Started", "Reference", "Deep Dive"];
  return groups
    .map((groupName) => {
      const links = PAGES.filter((p) => p.group === groupName)
        .map((p) => {
          const active = p.slug === currentSlug ? ' aria-current="page"' : "";
          return `<li><a href="./${p.slug}"${active}>${escapeHtml(p.title)}</a></li>`;
        })
        .join("");
      return `<div class="docs-nav-group"><h2>${escapeHtml(groupName)}</h2><ul>${links}</ul></div>`;
    })
    .join("");
}

function renderToc(toc) {
  if (toc.length === 0) return "";
  const items = toc
    .map(
      (entry) =>
        `<li class="toc-level-${entry.level}"><a href="#${escapeHtml(entry.id)}">${escapeHtml(entry.text)}</a></li>`,
    )
    .join("");
  return `<aside class="docs-toc" aria-label="On this page"><h2>On this page</h2><ul>${items}</ul></aside>`;
}

function renderPagination(index) {
  const prev = index > 0 ? PAGES[index - 1] : null;
  const next = index < PAGES.length - 1 ? PAGES[index + 1] : null;
  if (!prev && !next) return "";

  const prevHtml = prev
    ? `<a class="docs-page-link docs-page-link--prev" href="./${prev.slug}"><span class="docs-page-dir">Previous</span><span class="docs-page-title">${escapeHtml(prev.title)}</span></a>`
    : `<span></span>`;
  const nextHtml = next
    ? `<a class="docs-page-link docs-page-link--next" href="./${next.slug}"><span class="docs-page-dir">Next</span><span class="docs-page-title">${escapeHtml(next.title)}</span></a>`
    : `<span></span>`;

  return `<nav class="docs-pagination" aria-label="Page navigation">${prevHtml}${nextHtml}</nav>`;
}

function renderDocument(page, index, contentHtml, toc) {
  const sidebarHtml = renderSidebar(page.slug);
  const tocHtml = renderToc(toc);
  const paginationHtml = renderPagination(index);
  const pageTitle = page.slug === "index.html" ? "Documentation — actual-mcp" : `${page.title} — actual-mcp Docs`;
  const canonicalUrl = `https://pedroliu1999.github.io/actual-mcp/docs/${page.slug === "index.html" ? "" : page.slug}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <script>
    try {
      const savedScheme = localStorage.getItem("color-scheme");
      if (savedScheme === "light" || savedScheme === "dark") {
        document.querySelector('meta[name="color-scheme"]').content = savedScheme;
      }
    } catch {}
  </script>
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(page.description)}">
  <meta name="theme-color" content="#6B46C1">

  <!-- OpenGraph -->
  <meta property="og:type" content="article">
  <meta property="og:title" content="${escapeHtml(pageTitle)}">
  <meta property="og:description" content="${escapeHtml(page.description)}">
  <meta property="og:image" content="../assets/icon-512.png">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">

  <!-- Icons & Manifest -->
  <link rel="icon" href="../assets/favicon.ico" sizes="48x48">
  <link rel="icon" href="../assets/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="../assets/apple-touch-icon.png">
  <link rel="manifest" href="../site.webmanifest">

  <link rel="stylesheet" href="../styles.css">
  <link rel="stylesheet" href="../docs.css">
  <script type="module" src="../docs.js"></script>
</head>
<body id="top">
  <a class="skip-link" href="#main-content">Skip to main content</a>

  <header class="site-header">
    <div class="container header-inner">
      <a class="brand-link" href="../index.html" aria-label="actual-mcp home">
        <img
          class="brand-logo brand-logo--light"
          src="../assets/actual-mcp-horizontal.svg"
          alt="actual-mcp"
          width="172"
          height="40"
          fetchpriority="high"
        >
        <img
          class="brand-logo brand-logo--dark"
          src="../assets/actual-mcp-horizontal-dark.svg"
          alt="actual-mcp"
          width="172"
          height="40"
        >
      </a>

      <nav class="site-nav" aria-label="Primary">
        <ul class="nav-list">
          <li><a href="../index.html#features">Features</a></li>
          <li><a href="../index.html#tools">Tools</a></li>
          <li><a href="../index.html#deployment">Deploy</a></li>
          <li><a href="../index.html#setup">Setup</a></li>
          <li><a href="../index.html#architecture">Architecture</a></li>
          <li><a href="./index.html" aria-current="page">Docs</a></li>
          <li><a href="https://github.com/PedroLiu1999/actual-mcp" target="_blank" rel="noopener noreferrer">GitHub</a></li>
        </ul>
      </nav>

      <button type="button" class="theme-toggle" id="theme-toggle" aria-live="off">
        <svg class="theme-icon theme-icon--to-dark" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>
        </svg>
        <svg class="theme-icon theme-icon--to-light" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4"/>
          <path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>
        </svg>
        <span class="visually-hidden theme-label--to-dark">Switch to dark theme</span>
        <span class="visually-hidden theme-label--to-light">Switch to light theme</span>
      </button>
    </div>
  </header>

  <div class="container docs-shell">
    <aside class="docs-sidebar" aria-label="Documentation navigation">
      <details class="docs-mobile-nav" open>
        <summary>Documentation Menu</summary>
        <nav class="docs-nav">${sidebarHtml}</nav>
      </details>
    </aside>

    <main id="main-content" class="docs-main">
      <article class="prose">
        ${contentHtml}
      </article>
      ${paginationHtml}
    </main>

    ${tocHtml}
  </div>

  <footer class="site-footer">
    <div class="container footer-inner">
      <div class="footer-brand">
        <img
          class="brand-logo brand-logo--light"
          src="../assets/actual-mcp-horizontal.svg"
          alt="actual-mcp"
          width="140"
          height="32"
          loading="lazy"
        >
        <img
          class="brand-logo brand-logo--dark"
          src="../assets/actual-mcp-horizontal-dark.svg"
          alt="actual-mcp"
          width="140"
          height="32"
          loading="lazy"
        >
        <p class="footer-tagline">Self-hosted Model Context Protocol server for Actual Budget.</p>
      </div>

      <div class="footer-links">
        <div class="footer-col">
          <h3>Documentation</h3>
          <ul>
            <li><a href="./index.html">Overview</a></li>
            <li><a href="./quick-start-docker-vps.html">Docker / VPS Guide</a></li>
            <li><a href="./deploy-on-vercel.html">Vercel Deployment</a></li>
            <li><a href="./connecting-ai-clients.html">Connecting AI Clients</a></li>
            <li><a href="./mcp-tools-reference.html">MCP Tools Reference</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h3>Project</h3>
          <ul>
            <li><a href="../index.html">Landing Page</a></li>
            <li><a href="https://github.com/PedroLiu1999/actual-mcp" target="_blank" rel="noopener noreferrer">Repository</a></li>
            <li><a href="https://github.com/PedroLiu1999/actual-mcp/releases" target="_blank" rel="noopener noreferrer">Releases</a></li>
            <li><a href="https://github.com/PedroLiu1999/actual-mcp/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">License (MIT)</a></li>
          </ul>
        </div>
      </div>
    </div>
  </footer>
</body>
</html>
`;
}

mkdirSync(OUT_DIR, { recursive: true });

for (const [index, page] of PAGES.entries()) {
  const mdPath = path.join(WIKI_DIR, page.source);
  const markdown = readFileSync(mdPath, "utf8");
  const { contentHtml, toc } = parseMarkdown(markdown);
  const html = renderDocument(page, index, contentHtml, toc);
  writeFileSync(path.join(OUT_DIR, page.slug), html, "utf8");
}

console.log(`Generated ${PAGES.length} documentation pages in ${path.relative(ROOT_DIR, OUT_DIR)}/`);
