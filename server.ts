import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  computeServerSha256,
  TRUSTED_SOT_HOSTS,
  validatePublicWebUrl,
} from './src/server/webSotGuard';
import {
  parseAndValidateGithubTarget,
  sanitizeGithubFilePath,
  validateGithubOwner,
  validateGithubRef,
  validateGithubRepo,
} from './src/server/githubConnectorGuard';
import {
  extractTextFromCompressedPdf,
  runIsolatedJsSandbox,
} from './src/server/craftSandbox';
import { createApiSecurityGuards } from './src/server/apiSecurity';
import {
  deleteSessionSnapshot,
  readSessionSnapshot,
  writeSessionSnapshot,
} from './src/server/sessionSnapshotStore';
import {
  fetchPublicWebUrl,
  parseSotDocument,
  performWebSotLookup,
} from './src/server/webSotService';
import {
  fetchOpenWebSoil,
  searchFullOpenWeb,
} from './src/server/openWebService';
import { performLexicalAndKnowledgeResearch } from './src/server/lexicalResearchService';
import {
  performBroadWebSearch,
  performWikidataRelationalGraphResearch,
} from './src/server/broadKnowledgeService';
import {
  fetchAllowlistedGithubUrl,
  GithubRepoInspectPayload,
  inspectGithubRepository,
} from './src/server/githubService';
import { handleCraftJsonRpcRequest } from './src/engine/craftMcpBridge';
import {
  createEmptyCraftWorkspace,
  getCraftToolRegistry,
  executeMcpToolCall,
  hydrateCraftWorkspaceFromRpc,
} from './src/engine/craftRuntime';
import {
  runAdaptExistingRepo,
  runLiveSystemVerification,
  sanitizeExistingFilesInput,
} from './src/server/mizanCodingRunner';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;
  const BIND_HOST = process.env.MIZAN_BIND_HOST || '127.0.0.1';
  app.set('trust proxy', 1);

  const security = createApiSecurityGuards();
  const generalApiLimiter = security.createRateLimiter({
    windowMs: 60_000,
    maxRequests: 120,
    bucketName: 'api',
  });
  const heavyApiLimiter = security.createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    bucketName: 'craft-proxy',
  });

  app.use('/api', generalApiLimiter);
  app.get('/api/session', security.issueSession);

  const sessionSnapshotsDir = path.resolve(__dirname, '.mizan-sessions');

  // Per-session durable checkpoint endpoints (isolated per authenticated session)
  app.get('/api/memory/snapshot', security.requireSessionAndOrigin, async (req, res) => {
    try {
      const partitionKey = security.getSessionPartitionKey(req);
      const snapshot = await readSessionSnapshot(sessionSnapshotsDir, partitionKey);
      res.json({ ok: true, snapshot });
    } catch {
      res.json({ ok: true, snapshot: null });
    }
  });

  app.post(
    '/api/memory/snapshot',
    security.requireSessionAndOrigin,
    express.json({ limit: '4mb' }),
    async (req, res) => {
      try {
        const snapshot = req.body?.snapshot;
        if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
          res.status(400).json({ ok: false, error: 'Invalid memory snapshot payload.' });
          return;
        }
        const partitionKey = security.getSessionPartitionKey(req);
        await writeSessionSnapshot(
          sessionSnapshotsDir,
          partitionKey,
          snapshot as Record<string, unknown>
        );
        res.json({ ok: true, updatedAt: snapshot.updatedAt ?? Date.now() });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to write memory checkpoint.',
        });
      }
    }
  );

  app.delete('/api/memory/snapshot', security.requireSessionAndOrigin, async (req, res) => {
    try {
      const partitionKey = security.getSessionPartitionKey(req);
      await deleteSessionSnapshot(sessionSnapshotsDir, partitionKey);
    } catch {
      // Snapshot may not exist
    }
    res.json({ ok: true });
  });

  // Safe FlateDecode PDF text extraction (2 MB cap, decompression-bomb-safe)
  app.post(
    '/api/craft/inflate-pdf',
    security.requireSessionAndOrigin,
    heavyApiLimiter,
    express.json({ limit: '2mb' }),
    (req, res) => {
      const b64 = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';
      if (!b64 || b64.length > 2_800_000) {
        res.status(400).json({ ok: false, error: 'Invalid or oversized PDF payload.' });
        return;
      }
      try {
        const pdfBytes = new Uint8Array(Buffer.from(b64, 'base64'));
        const out = extractTextFromCompressedPdf(pdfBytes);
        res.json({ ok: true, extractedText: out.extractedText, inflatedStreams: out.inflatedStreams });
      } catch {
        res.status(400).json({ ok: false, error: 'Unable to inflate PDF streams.' });
      }
    }
  );

  // Craft App MCP / JSON-RPC 2.0 Bridge
  app.post(
    '/api/craft/rpc',
    security.requireSessionAndOrigin,
    heavyApiLimiter,
    express.json({ limit: '4mb' }),
    async (req, res) => {
      try {
        const rpcWorkspaceRaw =
          (req.body as { params?: { _workspace?: unknown; workspace?: unknown } })
            ?.params?._workspace ??
          (req.body as { params?: { workspace?: unknown } })?.params?.workspace;
        const rpcRes = await handleCraftJsonRpcRequest(
          req.body,
          getCraftToolRegistry(
            rpcWorkspaceRaw
              ? hydrateCraftWorkspaceFromRpc(rpcWorkspaceRaw)
              : createEmptyCraftWorkspace()
          ),
          async (mcpName, args, ctx) => {
            const workspace = ctx?.workspace
              ? hydrateCraftWorkspaceFromRpc(ctx.workspace)
              : createEmptyCraftWorkspace();
            const out = await executeMcpToolCall(
              mcpName,
              args,
              workspace,
              async (code, input) => runIsolatedJsSandbox(code, input)
            );
            return {
              ok: out.ok,
              text: out.text,
              structured: out.structured,
            };
          }
        );
        res.status(rpcRes.error ? 400 : 200).json(rpcRes);
      } catch {
        res.status(500).json({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32603, message: 'Internal Craft JSON-RPC error.' },
        });
      }
    }
  );

  app.use(express.json({ limit: '64kb' }));

  // Isolated JavaScript AST Sandbox (zero host/shell/vm access, 1.2s timeout)
  app.post('/api/craft/exec', security.requireSessionAndOrigin, heavyApiLimiter, (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const input = req.body?.input;
    const outcome = runIsolatedJsSandbox(code, input);
    res.status(outcome.ok ? 200 : 400).json(outcome);
  });

  // 1. Return Web research capabilities & structured index hosts (Open Web enabled for all public domains)
  app.get('/api/web-sot/sources', (_req, res) => {
    res.json({
      ok: true,
      mode: 'open-web',
      allPublicDomains: true,
      sources: TRUSTED_SOT_HOSTS,
    });
  });

  // 2. Live Topic Lookup against Wikipedia REST Summary API (EN or AR)
  //    Protected by same-origin session guard + heavy proxy rate limiter to prevent outbound amplification.
  app.get(
    '/api/web-sot/lookup',
    security.requireSessionAndOrigin,
    heavyApiLimiter,
    async (req, res) => {
      const rawQ = typeof req.query.q === 'string' ? req.query.q : '';
      const rawAspect = typeof req.query.aspect === 'string' ? req.query.aspect : '';
      const lang = req.query.lang === 'ar' ? 'ar' : 'en';
      const result = await performWebSotLookup({ rawQ, rawAspect, lang });
      res.status(result.status).json(result.body);
    }
  );

  // 2B. Structured Lexical & Knowledge Self-Research (Wiktionary + Wikidata)
  //     Protected by same-origin session guard + heavy proxy rate limiter.
  app.get(
    '/api/web-sot/research-lexicon',
    security.requireSessionAndOrigin,
    heavyApiLimiter,
    async (req, res) => {
      const rawTerm = typeof req.query.term === 'string' ? req.query.term : '';
      const rawAttrs = typeof req.query.attrs === 'string' ? req.query.attrs : '';
      const rawExpectedType = typeof req.query.expectedType === 'string' ? req.query.expectedType : '';
      const rawQid = typeof req.query.qid === 'string' ? req.query.qid : '';
      const lang = req.query.lang === 'ar' ? 'ar' : undefined;
      const result = await performLexicalAndKnowledgeResearch({
        rawTerm,
        lang,
        rawAttrs,
        rawExpectedType,
        rawQid,
      });
      res.status(result.status).json(result.body);
    }
  );

  // 2B-BROAD. Broad Multi-Source Open Web Search (all public web domains + Wikipedia + Wikidata + OpenAlex + arXiv + HN + StackExchange)
  app.get(
    '/api/web-sot/search',
    security.requireSessionAndOrigin,
    heavyApiLimiter,
    async (req, res) => {
      const rawQuery = typeof req.query.q === 'string' ? req.query.q : '';
      const lang = req.query.lang === 'ar' ? 'ar' : req.query.lang === 'en' ? 'en' : undefined;
      const [broadResult, openWebResult] = await Promise.all([
        performBroadWebSearch({ rawQuery, lang }),
        rawQuery.trim()
          ? searchFullOpenWeb({ rawQuery, lang, limit: 10 })
          : Promise.resolve(null),
      ]);

      if (broadResult.status !== 200 || !broadResult.body.ok) {
        if (openWebResult && openWebResult.results.length > 0) {
          res.status(200).json({
            ok: true,
            query: openWebResult.query,
            lang: openWebResult.lang,
            fetchedAt: new Date().toISOString(),
            sourceSha256: computeServerSha256(JSON.stringify(openWebResult.results)),
            results: openWebResult.results.map((r) => ({
              source: r.source,
              sourceHost: r.sourceHost,
              title: r.title,
              snippet: r.snippet,
              url: r.url,
            })),
            equivalences: [],
            taxonomy: [],
            relationalTriples: [],
            sourcesQueried: openWebResult.sourcesQueried,
          });
          return;
        }
        res.status(broadResult.status).json(broadResult.body);
        return;
      }

      const existingUrls = new Set(broadResult.body.results.map((r) => r.url.toLowerCase()));
      const extraItems = (openWebResult?.results ?? [])
        .filter((r) => !existingUrls.has(r.url.toLowerCase()))
        .map((r) => ({
          source: r.source as 'duckduckgo',
          sourceHost: r.sourceHost,
          title: r.title,
          snippet: r.snippet,
          url: r.url,
        }));

      res.status(200).json({
        ...broadResult.body,
        results: [...broadResult.body.results, ...extraItems],
        sourcesQueried: Array.from(
          new Set([
            ...broadResult.body.sourcesQueried,
            ...(openWebResult?.sourcesQueried ?? []),
          ])
        ),
      });
    }
  );

  // 2C. Full Open-Web Soil Retrieval (direct public URL fetch OR multi-domain open web search + live page read)
  app.post(
    '/api/web-sot/open-soil',
    security.requireSessionAndOrigin,
    heavyApiLimiter,
    async (req, res) => {
      const rawQuery = typeof req.body?.query === 'string' ? req.body.query : '';
      const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
      const lang = req.body?.lang === 'ar' ? 'ar' : req.body?.lang === 'en' ? 'en' : undefined;
      const result = await fetchOpenWebSoil({ rawQuery, rawUrl, lang });
      res.status(result.status).json(result.body);
    }
  );

  // 2B-GRAPH. Live Multi-Hop Wikidata Relational Graph Harvester (feeds Fault-Tolerant GCD & أ-ص-ل_k)
  app.get(
    '/api/web-sot/graph',
    security.requireSessionAndOrigin,
    heavyApiLimiter,
    async (req, res) => {
      const rawTopics = typeof req.query.topics === 'string' ? req.query.topics : '';
      const lang = req.query.lang === 'ar' ? 'ar' : req.query.lang === 'en' ? 'en' : undefined;
      const rawHops = typeof req.query.hops === 'string' ? Number(req.query.hops) : 2;
      const hops = rawHops === 1 ? 1 : 2;
      const result = await performWikidataRelationalGraphResearch({ rawTopics, lang, hops });
      res.status(result.status).json(result.body);
    }
  );

  // 3. Direct Public Web URL Fetch (all public HTTP/HTTPS domains, DNS private-IP guarded)
  app.post(
    '/api/web-sot/fetch',
    security.requireSessionAndOrigin,
    heavyApiLimiter,
    async (req, res) => {
      const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
      const check = validatePublicWebUrl(rawUrl);
      if (!check.valid || !check.normalizedUrl) {
        res.status(403).json({
          ok: false,
          error: check.reason ?? 'URL blocked by private-network safety guard.',
        });
        return;
      }

      const outcome = await fetchPublicWebUrl(check.normalizedUrl);
      if (!outcome.ok) {
        res.status(outcome.httpStatus >= 400 ? outcome.httpStatus : 502).json({
          ok: false,
          sourceHost: outcome.host,
          sourceUrl: outcome.finalUrl,
          httpStatus: outcome.httpStatus,
          error: outcome.error ?? 'Failed to fetch public web URL.',
        });
        return;
      }

      const doc = parseSotDocument(outcome);
      const fetchedAt = new Date().toISOString();
      const canonicalPayload = JSON.stringify({
        canonicalUrl: doc.canonicalUrl,
        description: doc.description,
        extract: doc.extract,
        sourceHost: outcome.host,
        title: doc.title,
      });
      const sourceSha256 = computeServerSha256(canonicalPayload);

      res.json({
        ok: true,
        lang: outcome.host.startsWith('ar.') || /[\u0600-\u06FF]/.test(doc.extract.slice(0, 300)) ? 'ar' : 'en',
        sourceHost: outcome.host,
        sourceUrl: doc.canonicalUrl,
        apiUrl: outcome.finalUrl,
        title: doc.title,
        description: doc.description,
        extract: doc.extract,
        rawText: outcome.bodyText.slice(0, 64_000),
        contentType: outcome.contentType,
        httpStatus: outcome.httpStatus,
        fetchedAt,
        sourceSha256,
      });
    }
  );

  // 4. Live Allowlisted GitHub Connector (Org/User, Repository, or Direct SKILL.md / AGENTS.md File)
  app.post(
    '/api/github/connect',
    security.requireSessionAndOrigin,
    heavyApiLimiter,
    async (req, res) => {
      const rawTarget = typeof req.body?.target === 'string' ? req.body.target : '';
      const parsed = parseAndValidateGithubTarget(rawTarget);
      if (!parsed.valid || !parsed.target) {
        res.status(400).json({
          ok: false,
          error: parsed.reason ?? 'Invalid or disallowed GitHub target.',
        });
        return;
      }

      const fetchedAt = new Date().toISOString();
      const target = parsed.target;

      if (target.kind === 'FILE') {
        const rawOut = await fetchAllowlistedGithubUrl(target.rawUrl);
        if (!rawOut.ok) {
          res.status(rawOut.httpStatus >= 400 ? rawOut.httpStatus : 502).json({
            ok: false,
            error: rawOut.error ?? `Failed to fetch ${target.filePath} from ${target.owner}/${target.repo}.`,
            sourceUrl: target.canonicalUrl,
            httpStatus: rawOut.httpStatus,
          });
          return;
        }
        const fileSha256 = computeServerSha256(rawOut.bodyText);
        const sourceSha256 = computeServerSha256(
          JSON.stringify({ kind: 'FILE', url: target.canonicalUrl, fileSha256 })
        );
        res.json({
          ok: true,
          kind: 'FILE',
          owner: target.owner,
          repo: target.repo,
          ref: target.ref,
          canonicalUrl: target.canonicalUrl,
          file: {
            path: target.filePath,
            rawUrl: rawOut.finalUrl,
            content: rawOut.bodyText,
            sha256: fileSha256,
          },
          fetchedAt,
          sourceSha256,
        });
        return;
      }

      if (target.kind === 'REPO') {
        const inspected = await inspectGithubRepository(target.owner, target.repo, target.ref);
        if (!inspected.ok) {
          res.status(inspected.httpStatus >= 400 ? inspected.httpStatus : 502).json({
            ok: false,
            error: inspected.error,
            sourceUrl: target.canonicalUrl,
            httpStatus: inspected.httpStatus,
          });
          return;
        }
        const sourceSha256 = computeServerSha256(
          JSON.stringify({
            kind: 'REPO',
            fullName: inspected.data.fullName,
            branch: inspected.data.defaultBranch,
            skillSha: inspected.data.discoveredSkillFile?.sha256 ?? null,
            rootCount: inspected.data.rootFiles.length,
          })
        );
        res.json({
          ok: true,
          kind: 'REPO',
          owner: target.owner,
          canonicalUrl: target.canonicalUrl,
          activeRepo: inspected.data,
          repos: [
            {
              name: inspected.data.repo,
              fullName: inspected.data.fullName,
              description: inspected.data.description,
              language: inspected.data.language,
              stars: inspected.data.stars,
              defaultBranch: inspected.data.defaultBranch,
              htmlUrl: inspected.data.htmlUrl,
            },
          ],
          fetchedAt,
          sourceSha256,
        });
        return;
      }

      const [profileOut, reposOut] = await Promise.all([
        fetchAllowlistedGithubUrl(`https://api.github.com/users/${encodeURIComponent(target.owner)}`),
        fetchAllowlistedGithubUrl(
          `https://api.github.com/users/${encodeURIComponent(target.owner)}/repos?per_page=15&sort=updated`
        ),
      ]);

      if (!reposOut.ok) {
        res.status(reposOut.httpStatus >= 400 ? reposOut.httpStatus : 502).json({
          ok: false,
          error: reposOut.error ?? `Unable to list repositories for GitHub owner "${target.owner}".`,
          sourceUrl: target.canonicalUrl,
          httpStatus: reposOut.httpStatus,
        });
        return;
      }

      let profileBio = '';
      let profileName = target.owner;
      let profileType = 'Organization';
      if (profileOut.ok) {
        try {
          const prof = JSON.parse(profileOut.bodyText) as Record<string, unknown>;
          if (typeof prof.name === 'string' && prof.name.trim()) profileName = prof.name.trim();
          if (typeof prof.bio === 'string' && prof.bio.trim()) profileBio = prof.bio.trim();
          if (typeof prof.type === 'string') profileType = prof.type;
        } catch {
          // Non-fatal
        }
      }

      const repos: Array<{
        name: string;
        fullName: string;
        description: string;
        language: string;
        stars: number;
        defaultBranch: string;
        htmlUrl: string;
      }> = [];
      try {
        const rawRepos = JSON.parse(reposOut.bodyText) as unknown;
        if (Array.isArray(rawRepos)) {
          for (const r of rawRepos) {
            if (!r || typeof r !== 'object') continue;
            const rec = r as Record<string, unknown>;
            const name = typeof rec.name === 'string' ? rec.name : '';
            if (!name) continue;
            repos.push({
              name,
              fullName: typeof rec.full_name === 'string' ? rec.full_name : `${target.owner}/${name}`,
              description: typeof rec.description === 'string' ? rec.description : '',
              language: typeof rec.language === 'string' ? rec.language : 'Unknown',
              stars: typeof rec.stargazers_count === 'number' ? rec.stargazers_count : 0,
              defaultBranch: typeof rec.default_branch === 'string' ? rec.default_branch : 'main',
              htmlUrl: `https://github.com/${target.owner}/${name}`,
            });
          }
        }
      } catch {
        res.status(502).json({ ok: false, error: 'Malformed repository list returned by GitHub API.' });
        return;
      }

      const rankedRepos = [...repos].sort((a, b) => b.stars - a.stars);
      let activeRepo: GithubRepoInspectPayload | undefined;
      if (rankedRepos.length > 0) {
        const flagship = rankedRepos[0];
        const inspected = await inspectGithubRepository(target.owner, flagship.name, flagship.defaultBranch);
        if (inspected.ok) {
          activeRepo = inspected.data;
        }
      }

      const sourceSha256 = computeServerSha256(
        JSON.stringify({
          kind: 'ORG_OR_USER',
          owner: target.owner,
          repoNames: rankedRepos.slice(0, 12).map((r) => r.name),
          activeRepo: activeRepo?.fullName ?? null,
          skillSha: activeRepo?.discoveredSkillFile?.sha256 ?? null,
        })
      );

      res.json({
        ok: true,
        kind: 'ORG_OR_USER',
        owner: target.owner,
        profileName,
        profileBio,
        profileType,
        canonicalUrl: target.canonicalUrl,
        repos: rankedRepos.slice(0, 12),
        activeRepo,
        fetchedAt,
        sourceSha256,
      });
    }
  );

  // 4b. Search public GitHub repositories for declarative agent skills (never installs)
  app.post(
    '/api/github/search-skills',
    security.requireSessionAndOrigin,
    heavyApiLimiter,
    async (req, res) => {
      const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      const query = rawQuery.replace(/[^\p{L}\p{N} _+.#-]/gu, ' ').replace(/\s+/g, ' ').slice(0, 80).trim();
      if (query.length < 2) {
        res.status(400).json({ ok: false, error: 'Provide a skill search query.' });
        return;
      }
      const ghQuery = `${query} skill in:name,description,readme`;
      const out = await fetchAllowlistedGithubUrl(
        `https://api.github.com/search/repositories?q=${encodeURIComponent(ghQuery)}&sort=stars&order=desc&per_page=8`
      );
      if (!out.ok) {
        res.status(out.httpStatus >= 400 ? out.httpStatus : 502).json({
          ok: false,
          error: out.error ?? 'GitHub skill search failed.',
          httpStatus: out.httpStatus,
        });
        return;
      }
      try {
        const parsed = JSON.parse(out.bodyText) as { items?: unknown[] };
        const candidates = (Array.isArray(parsed.items) ? parsed.items : []).flatMap((item) => {
          if (!item || typeof item !== 'object') return [];
          const r = item as Record<string, unknown>;
          const fullName = typeof r.full_name === 'string' ? r.full_name : '';
          if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(fullName)) return [];
          return [{
            fullName,
            description: typeof r.description === 'string' ? r.description.slice(0, 240) : '',
            stars: typeof r.stargazers_count === 'number' ? r.stargazers_count : 0,
            htmlUrl: `https://github.com/${fullName}`,
            defaultBranch: typeof r.default_branch === 'string' ? r.default_branch : 'main',
            topics: Array.isArray(r.topics) ? r.topics.filter((t): t is string => typeof t === 'string').slice(0, 8) : [],
          }];
        });
        res.json({
          ok: true,
          query,
          candidates,
          fetchedAt: new Date().toISOString(),
          sourceSha256: computeServerSha256(JSON.stringify({ query, candidates: candidates.map((c) => c.fullName) })),
        });
      } catch {
        res.status(502).json({ ok: false, error: 'Malformed GitHub skill search response.' });
      }
    }
  );

  // 5. Fetch a Specific Source/Config/Skill File from a Connected GitHub Repo
  app.post(
    '/api/github/fetch-file',
    security.requireSessionAndOrigin,
    heavyApiLimiter,
    async (req, res) => {
      const owner = validateGithubOwner(typeof req.body?.owner === 'string' ? req.body.owner : '');
      const repo = validateGithubRepo(typeof req.body?.repo === 'string' ? req.body.repo : '');
      const filePath = sanitizeGithubFilePath(typeof req.body?.path === 'string' ? req.body.path : '');
      const ref = validateGithubRef(typeof req.body?.ref === 'string' ? req.body.ref : 'main') ?? 'main';

      if (!owner || !repo || !filePath) {
        res.status(400).json({
          ok: false,
          error: 'Provide valid GitHub owner, repo, and safe relative file path.',
        });
        return;
      }

      const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(ref)}/${filePath}`;
      const rawOut = await fetchAllowlistedGithubUrl(rawUrl);
      if (!rawOut.ok) {
        res.status(rawOut.httpStatus >= 400 ? rawOut.httpStatus : 502).json({
          ok: false,
          error: rawOut.error ?? `File "${filePath}" not found in ${owner}/${repo}@${ref}.`,
          httpStatus: rawOut.httpStatus,
        });
        return;
      }

      const fileSha256 = computeServerSha256(rawOut.bodyText);
      res.json({
        ok: true,
        owner,
        repo,
        ref,
        path: filePath,
        canonicalUrl: `https://github.com/${owner}/${repo}/blob/${ref}/${filePath}`,
        rawUrl: rawOut.finalUrl,
        content: rawOut.bodyText,
        sha256: fileSha256,
        fetchedAt: new Date().toISOString(),
      });
    }
  );

  // 6. Mīzān Coding Live Compiler & Test Verification Oracle (server-compiled pure TS only)
  app.post(
    '/api/mizan/verify-system',
    security.requireSessionAndOrigin,
    heavyApiLimiter,
    express.json({ limit: '512kb' }),
    async (req, res) => {
      const kind = req.body?.kind;
      if (kind !== 'system' && kind !== 'spec' && kind !== 'adapt') {
        res.status(400).json({ ok: false, error: 'Unsupported verification mode.' });
        return;
      }
      try {
        const report =
          kind === 'adapt'
            ? await runLiveSystemVerification({
                kind: 'adapt',
                existingFiles: req.body?.existingFiles,
                rulesSpec: typeof req.body?.rulesSpec === 'string' ? req.body.rulesSpec : '',
              })
            : await runLiveSystemVerification({
                kind,
                spec: typeof req.body?.spec === 'string' ? req.body.spec : '',
              });
        res.status(200).json(report);
      } catch (err) {
        res.status(500).json({
          ok: false,
          verified: false,
          stage: 'validation',
          passed: 0,
          failed: 0,
          total: 0,
          durationMs: 0,
          fileCount: 0,
          tests: [],
          error: err instanceof Error ? err.message : 'Live verification failed unexpectedly.',
        });
      }
    }
  );

  // 7. Mīzān Coding Standards-First Existing Repo Adapter (Prisma / OpenAPI / TS -> Arabic IR)
  app.post(
    '/api/mizan/adapt-repo',
    security.requireSessionAndOrigin,
    heavyApiLimiter,
    express.json({ limit: '512kb' }),
    (req, res) => {
      const rulesSpec = typeof req.body?.rulesSpec === 'string' ? req.body.rulesSpec : '';
      const sanitized = sanitizeExistingFilesInput(req.body?.existingFiles);
      if (!sanitized.ok) {
        res.status(400).json({ ok: false, error: sanitized.error });
        return;
      }
      if (!rulesSpec.trim()) {
        res.status(400).json({ ok: false, error: 'Provide rules or actions to apply on top of the schema.' });
        return;
      }
      const adapted = runAdaptExistingRepo(sanitized.files, rulesSpec);
      res.status(200).json({ ok: true, adapted });
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, BIND_HOST, () => {
    console.log(`Mīzān server with Web SOT proxy listening on http://${BIND_HOST}:${PORT}`);
  });
}

void startServer();
