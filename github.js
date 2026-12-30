/*
 * DevDeck GitHub API client.
 * Vanilla JS, no dependencies, no build step. Plain <script> tag;
 * also loadable from Node for the local test harness.
 *
 * Talks to the GitHub REST API directly with fetch, using the
 * provider token from the user's own GitHub sign-in / connection.
 * The token is read through getToken() at call time, is only ever
 * sent to GitHub, and is never logged or stored by this module.
 * Every failure is a plain-English Error; nothing here fakes a
 * success: a release is only reported once GitHub confirms it.
 *
 * Usage:
 *   var gh = DevDeckGitHub.create({
 *     getToken: function () { return auth.getProviderToken(); },
 *     onUnauthorized: function () { ... } // token expired/revoked
 *   });
 *   gh.listRepos(); gh.verifyRepo("owner/name");
 *   gh.publishRelease("owner/name", "v1.0.3", "notes", fileOrNull);
 *   gh.createRepo({name:"my-product", description:"…", privateRepo:true});
 *   gh.listContents("owner/name", "src", "main");
 *   gh.getFile("owner/name", "src/app.js", "main");
 *   gh.putFile("owner/name", "src/app.js",
 *     {contentBase64:"…", message:"Update app.js", sha:"…", branch:"main"});
 *   gh.deleteFile("owner/name", "src/app.js",
 *     {message:"Delete app.js", sha:"…", branch:"main"});
 *   gh.getUser(); gh.listCommits("owner/name", 3);
 *   gh.listReleases("owner/name", 3);
 *   gh.countOpenPullRequests("owner/name");
 *   gh.getPages("owner/name");
 *   gh.detectWebsiteRoot("owner/name", "main");
 *   gh.enablePages("owner/name", "main", "/docs");
 *   gh.disablePages("owner/name");
 */
(function (global) {
  "use strict";

  var API_BASE = "https://api.github.com";
  var UPLOADS_BASE = "https://uploads.github.com";
  var REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

  function normalizeRepo(value) {
    var v = String(value || "").trim()
      .replace(/^https?:\/\/(www\.)?github\.com\//i, "")
      .replace(/\.git$/i, "")
      .replace(/\/+$/, "");
    return REPO_RE.test(v) ? v : "";
  }

  function normalizeTag(version) {
    var v = String(version || "").trim();
    if (!v) return "";
    return /^v/i.test(v) ? v : "v" + v;
  }

  // A product name ("Family Health & Medicine!") as a repository
  // name GitHub accepts: letters, numbers, dots, dashes and
  // underscores only, no leading/trailing separators.
  function sanitizeRepoName(name) {
    return String(name || "").trim()
      .replace(/[^A-Za-z0-9._-]+/g, "-")
      .replace(/-{2,}/g, "-")
      .replace(/^[._-]+|[._-]+$/g, "")
      .slice(0, 100)
      .replace(/[._-]+$/, "");
  }

  function isValidRepoName(name) {
    var v = String(name || "").trim();
    return /^[A-Za-z0-9._-]{1,100}$/.test(v) &&
      v !== "." && v !== ".." && !/\.git$/i.test(v);
  }

  // Encode a repository path segment by segment so folder names
  // with spaces or special characters reach GitHub intact, while
  // the slashes that separate folders stay slashes.
  function encodePath(path) {
    return String(path || "").split("/")
      .filter(function (part) { return part.length > 0; })
      .map(encodeURIComponent).join("/");
  }

  function cleanPath(path) {
    return String(path || "").trim()
      .replace(/\\/g, "/")
      .replace(/^\/+|\/+$/g, "")
      .replace(/\/{2,}/g, "/");
  }

  function isSafePath(path) {
    var v = cleanPath(path);
    if (!v) return false;
    return v.split("/").every(function (part) {
      return part && part !== "." && part !== "..";
    });
  }

  // UTF-8 safe base64 helpers (btoa alone breaks on non-Latin
  // text). Chunked so large files do not blow the call stack.
  function bytesToBase64(bytes) {
    var binary = "";
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null,
        bytes.subarray(i, i + chunk));
    }
    if (typeof btoa !== "undefined") return btoa(binary);
    return Buffer.from(binary, "binary").toString("base64");
  }

  function textToBase64(text) {
    var str = String(text == null ? "" : text);
    if (typeof TextEncoder !== "undefined") {
      return bytesToBase64(new TextEncoder().encode(str));
    }
    return Buffer.from(str, "utf8").toString("base64");
  }

  function base64ToText(b64) {
    var clean = String(b64 || "").replace(/\s+/g, "");
    var binary;
    if (typeof atob !== "undefined") {
      binary = atob(clean);
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      if (typeof TextDecoder !== "undefined") {
        return new TextDecoder("utf-8").decode(bytes);
      }
      return binary;
    }
    return Buffer.from(clean, "base64").toString("utf8");
  }

  function create(config) {
    config = config || {};
    var getToken = config.getToken || function () { return null; };
    var fetchImpl = config.fetch ||
      (typeof fetch !== "undefined" ? fetch : null);
    var onUnauthorized = config.onUnauthorized || function () {};

    function errorMessage(status, data, res, context) {
      var serverMsg = (data && data.message) || "";
      if (status === 401) {
        return "Your GitHub connection has expired or was revoked. " +
          "Reconnect GitHub and try again.";
      }
      if (status === 403) {
        var remaining = null;
        try {
          remaining = res && res.headers &&
            res.headers.get("x-ratelimit-remaining");
        } catch (e) {}
        if (remaining === "0" || /rate limit/i.test(serverMsg)) {
          return "GitHub is rate-limiting requests right now. " +
            "Wait a little and try again.";
        }
        return "GitHub refused this request. Your GitHub account may " +
          "not have permission for this repository, or the connection " +
          "needs to be approved again. Reconnect GitHub and check " +
          "that you can access the repository on GitHub.";
      }
      if (status === 404) {
        if (context === "contents") {
          return "That file or folder was not found on GitHub. " +
            "It may have been moved or deleted — refresh the file list.";
        }
        return "Repository not found on GitHub, or your GitHub " +
          "account cannot access it. Check the owner/name spelling.";
      }
      if (status === 422) {
        if (context === "pages") {
          if (/already.*(enabled|exists)|pages.*already/i.test(serverMsg)) {
            return "Website hosting is already turned on for this " +
              "repository. Refresh the hosting status in DevDeck.";
          }
          if (/private/i.test(serverMsg)) {
            return "Free website hosting needs a public repository. " +
              "This repository is private, so hosting was not " +
              "turned on. DevDeck never changes a repository's " +
              "visibility for you.";
          }
          return "GitHub could not turn on website hosting" +
            (serverMsg ? ": " + serverMsg : "") +
            ". Check that the repository has an index.html file " +
            "and try again.";
        }
        if (context === "create-repo") {
          var exists = data && Array.isArray(data.errors) &&
            data.errors.some(function (e) {
              return e.code === "already_exists" ||
                /already exists/i.test(e.message || "");
            });
          if (exists) {
            return "A repository with this name already exists on " +
              "your GitHub account. Choose a different name, or " +
              "link the existing repository instead.";
          }
          return "GitHub rejected this repository name or " +
            "description. Use letters, numbers, dots, dashes or " +
            "underscores in the name and try again.";
        }
        if (context === "contents") {
          return "GitHub rejected this file change. The file may " +
            "have changed on GitHub since you opened it — refresh " +
            "the file list and try again.";
        }
        var details = "";
        if (data && Array.isArray(data.errors) && data.errors.length) {
          details = data.errors.map(function (e) {
            if (e.code === "already_exists") {
              return "a release with this version already exists";
            }
            return e.message || e.code || "invalid value";
          }).join(", ");
        }
        return "GitHub rejected this" +
          (details ? ": " + details : "") +
          ". Check the version and release notes and try again.";
      }
      if (status === 409) {
        if (context === "contents") {
          return "This file changed on GitHub since you opened it, " +
            "so DevDeck did not overwrite it. Refresh the file " +
            "list, open the file again and re-apply your change.";
        }
        return "GitHub could not do this because the repository is " +
          "empty. Add a first commit on GitHub, then try again.";
      }
      return serverMsg
        ? "GitHub returned an error: " + serverMsg
        : "GitHub returned an error (" + status + "). Please try again.";
    }

    function request(url, options) {
      options = options || {};
      var token = getToken();
      if (!token) {
        return Promise.reject(new Error(
          "GitHub is not connected in this session. " +
          "Connect GitHub first, then try again."));
      }
      if (!fetchImpl) {
        return Promise.reject(new Error(
          "This device cannot make network requests."));
      }
      var headers = {
        "Accept": "application/vnd.github+json",
        "Authorization": "Bearer " + token,
        "X-GitHub-Api-Version": "2022-11-28"
      };
      var body;
      if (options.rawBody !== undefined) {
        body = options.rawBody;
        headers["Content-Type"] =
          options.contentType || "application/octet-stream";
      } else if (options.body !== undefined) {
        body = JSON.stringify(options.body);
        headers["Content-Type"] = "application/json";
      }
      // Never spin forever on a hung connection: abort after a
      // timeout and report it honestly. Uploads pass a longer
      // timeoutMs. Guarded so Node test harnesses without
      // AbortController still work.
      var timeoutMs = typeof options.timeoutMs === "number"
        ? options.timeoutMs
        : (typeof config.timeoutMs === "number" ? config.timeoutMs : 20000);
      var controller = null, timer = null, timedOut = false;
      var fetchOptions = {
        method: options.method || "GET",
        headers: headers,
        body: body
      };
      if (timeoutMs > 0 && typeof AbortController !== "undefined") {
        controller = new AbortController();
        fetchOptions.signal = controller.signal;
        timer = setTimeout(function () {
          timedOut = true;
          try { controller.abort(); } catch (e) {}
        }, timeoutMs);
      }
      function clearTimer() {
        if (timer !== null) { clearTimeout(timer); timer = null; }
      }
      var fetchPromise;
      try {
        fetchPromise = fetchImpl(url, fetchOptions);
      } catch (e) {
        clearTimer();
        return Promise.reject(new Error(
          "Could not reach GitHub. Check your connection and try again."));
      }
      return Promise.resolve(fetchPromise).then(function (res) {
        clearTimer();
        return res.text().then(function (text) {
          var data = null;
          try { data = text ? JSON.parse(text) : null; } catch (e) {}
          if (!res.ok) {
            if (res.status === 401) {
              try { onUnauthorized(); } catch (e) {}
            }
            var err = new Error(
              errorMessage(res.status, data, res, options.context));
            err.status = res.status;
            throw err;
          }
          return data;
        });
      }, function () {
        clearTimer();
        if (timedOut) {
          throw new Error(
            "GitHub took too long to respond. " +
            "Check your connection and try again.");
        }
        throw new Error(
          "Could not reach GitHub. Check your connection and try again.");
      });
    }

    function repoInfo(data) {
      data = data || {};
      return {
        fullName: data.full_name,
        name: data.name || "",
        owner: (data.owner && data.owner.login) || "",
        description: data.description || "",
        defaultBranch: data.default_branch || "",
        htmlUrl: data.html_url || "",
        privateRepo: !!data.private,
        canPush: !!(data.permissions && data.permissions.push),
        language: data.language || "",
        stars: data.stargazers_count || 0,
        forks: data.forks_count || 0,
        // GitHub counts open pull requests inside open_issues_count.
        openIssues: data.open_issues_count || 0,
        updatedAt: data.updated_at || "",
        pushedAt: data.pushed_at || "",
        archived: !!data.archived,
        fork: !!data.fork
      };
    }

    // The user's own repositories for the picker: owned, collaborated
    // on, and organisation repositories they belong to, most
    // recently updated first. Capped at 100; typing owner/name
    // still works for anything beyond that.
    function listRepos() {
      return request(API_BASE +
        "/user/repos?per_page=100&sort=updated" +
        "&affiliation=owner,collaborator,organization_member")
        .then(function (data) {
          var repos = (Array.isArray(data) ? data : []).map(repoInfo);
          return { repos: repos, capped: repos.length >= 100 };
        });
    }

    function latestRelease(repo) {
      return request(API_BASE + "/repos/" + repo + "/releases/latest")
        .then(function (data) {
          if (!data || !data.tag_name) return null;
          return { tag: data.tag_name, url: data.html_url || "" };
        }, function (err) {
          // 404 here simply means "no releases yet".
          if (err && err.status === 404) return null;
          throw err;
        });
    }

    // Verify a typed/picked owner/name against GitHub and report
    // real status: visibility, default branch, push permission and
    // the latest release when there is one.
    function verifyRepo(repo) {
      var clean = normalizeRepo(repo);
      if (!clean) {
        return Promise.reject(new Error(
          "Enter the repository as owner/name, for example " +
          "owner/repository-name."));
      }
      return request(API_BASE + "/repos/" + clean).then(function (data) {
        var info = repoInfo(data);
        return latestRelease(info.fullName).then(function (latest) {
          info.latestRelease = latest;
          return info;
        }, function () {
          info.latestRelease = null;
          info.latestReleaseChecked = false;
          return info;
        });
      });
    }

    function uploadAsset(repo, releaseId, file) {
      var url = UPLOADS_BASE + "/repos/" + repo + "/releases/" +
        releaseId + "/assets?name=" + encodeURIComponent(file.name);
      return request(url, {
        method: "POST",
        timeoutMs: 180000,
        rawBody: file,
        contentType: file.type || "application/octet-stream"
      }).then(function (data) {
        return {
          name: (data && data.name) || file.name,
          url: (data && data.browser_download_url) || ""
        };
      });
    }

    // Create a real, published (not draft) GitHub release. When a
    // file is given it is uploaded as a release asset afterwards.
    // If the release is created but the upload fails, the result
    // still reports the release and carries assetError, so the
    // caller can record what really happened instead of claiming
    // the file was uploaded.
    function publishRelease(repo, version, notes, file) {
      var clean = normalizeRepo(repo);
      var tag = normalizeTag(version);
      if (!clean) {
        return Promise.reject(new Error(
          "Link a GitHub repository first, then launch."));
      }
      if (!tag) {
        return Promise.reject(new Error("Enter the version to launch."));
      }
      return request(API_BASE + "/repos/" + clean + "/releases", {
        method: "POST",
        body: {
          tag_name: tag,
          name: tag,
          body: String(notes || ""),
          draft: false,
          prerelease: false
        }
      }).then(function (data) {
        var result = {
          tag: data.tag_name || tag,
          url: data.html_url || "",
          id: data.id || null,
          asset: null,
          assetError: null
        };
        if (!file) return result;
        if (!result.id) {
          result.assetError =
            "The release was published, but GitHub did not return " +
            "an ID for it, so the file could not be attached. " +
            "Attach it on GitHub if you still need it there.";
          return result;
        }
        return uploadAsset(clean, result.id, file).then(function (asset) {
          result.asset = asset;
          return result;
        }, function (err) {
          result.assetError =
            "The release was published, but the file upload failed: " +
            (err && err.message ? err.message : "unknown error") +
            " The release is live without the file; you can attach " +
            "it on GitHub.";
          return result;
        });
      });
    }

    // Create a new repository on the connected GitHub account,
    // with a README so it starts with a first commit and a
    // default branch. The caller links + verifies it afterwards;
    // nothing is reported created until GitHub confirms it.
    function createRepo(options) {
      options = options || {};
      var name = String(options.name || "").trim();
      if (!isValidRepoName(name)) {
        return Promise.reject(new Error(
          "Enter a repository name using letters, numbers, dots, " +
          "dashes or underscores."));
      }
      return request(API_BASE + "/user/repos", {
        method: "POST",
        context: "create-repo",
        body: {
          name: name,
          description: String(options.description || "").slice(0, 350),
          private: !!options.privateRepo,
          auto_init: true
        }
      }).then(function (data) {
        var info = repoInfo(data || {});
        info.latestRelease = null;
        info.latestReleaseChecked = true;
        return info;
      });
    }

    function contentsUrl(repo, path, branch) {
      var url = API_BASE + "/repos/" + repo + "/contents";
      var clean = cleanPath(path);
      if (clean) url += "/" + encodePath(clean);
      if (branch) url += "?ref=" + encodeURIComponent(branch);
      return url;
    }

    function contentItem(data) {
      return {
        name: data.name || "",
        path: data.path || "",
        type: data.type || "file", // file | dir | symlink | submodule
        size: typeof data.size === "number" ? data.size : 0,
        sha: data.sha || "",
        htmlUrl: data.html_url || "",
        downloadUrl: data.download_url || ""
      };
    }

    function requireRepo(repo) {
      var clean = normalizeRepo(repo);
      if (!clean) {
        throw new Error(
          "Link a GitHub repository first, then use Files.");
      }
      return clean;
    }

    // List one folder of the repository (default branch unless a
    // branch is given). Folders first, then files, each A–Z.
    function listContents(repo, path, branch) {
      var clean;
      try { clean = requireRepo(repo); }
      catch (e) { return Promise.reject(e); }
      if (path && !isSafePath(path)) {
        return Promise.reject(new Error("That folder path is not valid."));
      }
      return request(contentsUrl(clean, path, branch), {
        context: "contents"
      }).then(function (data) {
        var items = (Array.isArray(data) ? data : [data])
          .filter(Boolean).map(contentItem);
        items.sort(function (a, b) {
          var ad = a.type === "dir" ? 0 : 1;
          var bd = b.type === "dir" ? 0 : 1;
          if (ad !== bd) return ad - bd;
          return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1;
        });
        return { path: cleanPath(path), items: items };
      });
    }

    // Read one file. Text comes back decoded when GitHub returns
    // the content inline (files up to about 1 MB); larger files
    // come back with text === null and tooLarge === true so the
    // caller can say so honestly instead of faking an editor.
    function getFile(repo, path, branch) {
      var clean;
      try { clean = requireRepo(repo); }
      catch (e) { return Promise.reject(e); }
      if (!isSafePath(path)) {
        return Promise.reject(new Error("That file path is not valid."));
      }
      return request(contentsUrl(clean, path, branch), {
        context: "contents"
      }).then(function (data) {
        if (Array.isArray(data) || !data || data.type === "dir") {
          throw new Error("That path is a folder, not a file.");
        }
        var item = contentItem(data);
        item.text = null;
        item.tooLarge = false;
        if (data.encoding === "base64" && typeof data.content === "string") {
          try { item.text = base64ToText(data.content); }
          catch (e) { item.text = null; }
        } else if (item.size > 0) {
          item.tooLarge = true;
        } else {
          item.text = "";
        }
        return item;
      });
    }

    function commitResult(data, fallbackPath) {
      var content = (data && data.content) || {};
      var commit = (data && data.commit) || {};
      return {
        path: content.path || fallbackPath || "",
        sha: content.sha || "",
        htmlUrl: content.html_url || "",
        commitSha: commit.sha || "",
        commitUrl: commit.html_url || ""
      };
    }

    // Create or update one file in a single commit. Pass sha
    // when updating an existing file (GitHub requires it and
    // uses it to detect conflicts); omit it for a new file.
    function putFile(repo, path, options) {
      options = options || {};
      var clean;
      try { clean = requireRepo(repo); }
      catch (e) { return Promise.reject(e); }
      if (!isSafePath(path)) {
        return Promise.reject(new Error("That file path is not valid."));
      }
      if (typeof options.contentBase64 !== "string") {
        return Promise.reject(new Error("No file content was given."));
      }
      var body = {
        message: String(options.message || "").trim() ||
          ("Update " + cleanPath(path) + " from DevDeck"),
        content: options.contentBase64
      };
      if (options.sha) body.sha = options.sha;
      if (options.branch) body.branch = options.branch;
      return request(contentsUrl(clean, path), {
        method: "PUT",
        timeoutMs: 120000,
        context: "contents",
        body: body
      }).then(function (data) {
        return commitResult(data, cleanPath(path));
      });
    }

    // Delete one file in a single commit. sha is required by
    // GitHub so a changed file is never deleted blindly.
    function deleteFile(repo, path, options) {
      options = options || {};
      var clean;
      try { clean = requireRepo(repo); }
      catch (e) { return Promise.reject(e); }
      if (!isSafePath(path)) {
        return Promise.reject(new Error("That file path is not valid."));
      }
      if (!options.sha) {
        return Promise.reject(new Error(
          "Refresh the file list first — DevDeck needs the " +
          "file's current version before deleting it."));
      }
      var body = {
        message: String(options.message || "").trim() ||
          ("Delete " + cleanPath(path) + " from DevDeck"),
        sha: options.sha
      };
      if (options.branch) body.branch = options.branch;
      return request(contentsUrl(clean, path), {
        method: "DELETE",
        context: "contents",
        body: body
      }).then(function (data) {
        return commitResult(data, cleanPath(path));
      });
    }

    // The connected GitHub account, for the monitoring tab.
    // totalPrivateRepos is only present when the token may see
    // it; it stays null (not zero) when GitHub does not say.
    function getUser() {
      return request(API_BASE + "/user").then(function (data) {
        data = data || {};
        return {
          login: data.login || "",
          name: data.name || "",
          avatarUrl: data.avatar_url || "",
          htmlUrl: data.html_url || "",
          publicRepos: typeof data.public_repos === "number"
            ? data.public_repos : null,
          totalPrivateRepos: typeof data.total_private_repos === "number"
            ? data.total_private_repos : null,
          followers: data.followers || 0,
          following: data.following || 0
        };
      });
    }

    function cappedCount(value, fallback, max) {
      var n = parseInt(value, 10);
      if (!n || n < 1) n = fallback;
      return Math.min(n, max);
    }

    // Latest commits on the default branch, newest first.
    // An empty repository (409) honestly means no commits yet.
    function listCommits(repo, perPage) {
      var clean;
      try { clean = requireRepo(repo); }
      catch (e) { return Promise.reject(e); }
      return request(API_BASE + "/repos/" + clean +
        "/commits?per_page=" + cappedCount(perPage, 3, 30))
        .then(function (data) {
          return (Array.isArray(data) ? data : []).map(function (item) {
            item = item || {};
            var commit = item.commit || {};
            var author = commit.author || {};
            return {
              sha: item.sha || "",
              shortSha: String(item.sha || "").slice(0, 7),
              message: String(commit.message || "").split("\n")[0],
              authorName: author.name || "",
              authorLogin: (item.author && item.author.login) || "",
              date: author.date || "",
              htmlUrl: item.html_url || ""
            };
          });
        }, function (err) {
          if (err && err.status === 409) return [];
          throw err;
        });
    }

    // Recent releases, newest first as GitHub returns them.
    function listReleases(repo, perPage) {
      var clean;
      try { clean = requireRepo(repo); }
      catch (e) { return Promise.reject(e); }
      return request(API_BASE + "/repos/" + clean +
        "/releases?per_page=" + cappedCount(perPage, 3, 30))
        .then(function (data) {
          return (Array.isArray(data) ? data : []).map(function (item) {
            item = item || {};
            return {
              tag: item.tag_name || "",
              name: item.name || item.tag_name || "",
              publishedAt: item.published_at || item.created_at || "",
              htmlUrl: item.html_url || "",
              draft: !!item.draft,
              prerelease: !!item.prerelease
            };
          });
        });
    }

    // Open pull requests in one repository, via search (one
    // small request, count only). Callers cap how many
    // repositories they ask about so the API is not hammered.
    function countOpenPullRequests(repo) {
      var clean;
      try { clean = requireRepo(repo); }
      catch (e) { return Promise.reject(e); }
      var q = "repo:" + clean + " type:pr state:open";
      return request(API_BASE + "/search/issues?per_page=1&q=" +
        encodeURIComponent(q)).then(function (data) {
          return (data && typeof data.total_count === "number")
            ? data.total_count : 0;
        });
    }

    /* ---------- Website hosting (GitHub Pages) ----------
       Hosting is turned on or off only by these calls, which the
       UI makes only after the user confirms. Status is whatever
       GitHub reports: "built" means the site is live, anything
       else (building, queued, errored) is reported as-is and
       never rounded up to live. */

    function pagesInfo(data) {
      data = data || {};
      var source = data.source || {};
      return {
        enabled: true,
        status: String(data.status || ""),
        live: data.status === "built",
        url: data.html_url || "",
        sourceBranch: source.branch || "",
        sourcePath: source.path || "",
        cname: data.cname || ""
      };
    }

    // Current hosting state. GitHub answers 404 when hosting has
    // never been turned on — that honestly means "off", not an
    // error. Any other failure is thrown so the UI can say the
    // status could not be checked.
    function getPages(repo) {
      var clean;
      try { clean = requireRepo(repo); }
      catch (e) { return Promise.reject(e); }
      return request(API_BASE + "/repos/" + clean + "/pages", {
        context: "pages"
      }).then(function (data) {
        return pagesInfo(data);
      }, function (err) {
        if (err && err.status === 404) {
          return { enabled: false, status: "", live: false,
                   url: "", sourceBranch: "", sourcePath: "",
                   cname: "" };
        }
        throw err;
      });
    }

    // Where the website's index.html lives: the repository root
    // ("/") or the docs/ folder ("/docs"). Both are checked so
    // the caller can say when both exist (root wins). A missing
    // docs/ folder is normal, not an error; an empty repository
    // honestly has no index.html anywhere.
    function detectWebsiteRoot(repo, branch) {
      var clean;
      try { clean = requireRepo(repo); }
      catch (e) { return Promise.reject(e); }
      function hasIndex(path) {
        return listContents(clean, path, branch || undefined)
          .then(function (result) {
            return result.items.some(function (it) {
              return it.type === "file" &&
                it.name.toLowerCase() === "index.html";
            });
          }, function (err) {
            if (err && (err.status === 404 || err.status === 409)) {
              return false;
            }
            throw err;
          });
      }
      return Promise.all([hasIndex(""), hasIndex("docs")])
        .then(function (found) {
          return {
            root: found[0],
            docs: found[1],
            path: found[0] ? "/" : (found[1] ? "/docs" : "")
          };
        });
    }

    // Turn hosting on for one branch + path ("/" or "/docs").
    // GitHub's reply is the only proof: the returned status is
    // usually "building" first, so callers must not call the
    // site live until a later getPages reports "built".
    function enablePages(repo, branch, path) {
      var clean;
      try { clean = requireRepo(repo); }
      catch (e) { return Promise.reject(e); }
      if (path !== "/" && path !== "/docs") {
        return Promise.reject(new Error(
          "Website hosting can only publish from the repository " +
          "root or its docs folder."));
      }
      if (!String(branch || "").trim()) {
        return Promise.reject(new Error(
          "DevDeck does not know this repository's default " +
          "branch yet. Link the repository again to verify it, " +
          "then turn on hosting."));
      }
      return request(API_BASE + "/repos/" + clean + "/pages", {
        method: "POST",
        context: "pages",
        body: { source: { branch: String(branch).trim(), path: path } }
      }).then(function (data) {
        return pagesInfo(data);
      });
    }

    // Turn hosting off. GitHub answers 204 with no body; the
    // caller re-checks status afterwards instead of assuming.
    function disablePages(repo) {
      var clean;
      try { clean = requireRepo(repo); }
      catch (e) { return Promise.reject(e); }
      return request(API_BASE + "/repos/" + clean + "/pages", {
        method: "DELETE",
        context: "pages"
      }).then(function () {
        return { enabled: false, status: "", live: false,
                 url: "", sourceBranch: "", sourcePath: "",
                 cname: "" };
      });
    }

    return {
      listRepos: listRepos,
      verifyRepo: verifyRepo,
      latestRelease: latestRelease,
      publishRelease: publishRelease,
      uploadAsset: uploadAsset,
      createRepo: createRepo,
      listContents: listContents,
      getFile: getFile,
      putFile: putFile,
      deleteFile: deleteFile,
      getUser: getUser,
      listCommits: listCommits,
      listReleases: listReleases,
      countOpenPullRequests: countOpenPullRequests,
      getPages: getPages,
      detectWebsiteRoot: detectWebsiteRoot,
      enablePages: enablePages,
      disablePages: disablePages
    };
  }

  var api = {
    create: create,
    normalizeRepo: normalizeRepo,
    normalizeTag: normalizeTag,
    sanitizeRepoName: sanitizeRepoName,
    isValidRepoName: isValidRepoName,
    cleanPath: cleanPath,
    isSafePath: isSafePath,
    encodePath: encodePath,
    textToBase64: textToBase64,
    base64ToText: base64ToText,
    bytesToBase64: bytesToBase64
  };

  global.DevDeckGitHub = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api; // allows the local Node test harness
  }
})(typeof window !== "undefined" ? window : this);
