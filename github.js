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

  function create(config) {
    config = config || {};
    var getToken = config.getToken || function () { return null; };
    var fetchImpl = config.fetch ||
      (typeof fetch !== "undefined" ? fetch : null);
    var onUnauthorized = config.onUnauthorized || function () {};

    function errorMessage(status, data, res) {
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
        return "Repository not found on GitHub, or your GitHub " +
          "account cannot access it. Check the owner/name spelling.";
      }
      if (status === 422) {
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
      return fetchImpl(url, {
        method: options.method || "GET",
        headers: headers,
        body: body
      }).then(function (res) {
        return res.text().then(function (text) {
          var data = null;
          try { data = text ? JSON.parse(text) : null; } catch (e) {}
          if (!res.ok) {
            if (res.status === 401) {
              try { onUnauthorized(); } catch (e) {}
            }
            var err = new Error(errorMessage(res.status, data, res));
            err.status = res.status;
            throw err;
          }
          return data;
        });
      }, function () {
        throw new Error(
          "Could not reach GitHub. Check your connection and try again.");
      });
    }

    function repoInfo(data) {
      return {
        fullName: data.full_name,
        defaultBranch: data.default_branch || "",
        htmlUrl: data.html_url || "",
        privateRepo: !!data.private,
        canPush: !!(data.permissions && data.permissions.push)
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

    return {
      listRepos: listRepos,
      verifyRepo: verifyRepo,
      latestRelease: latestRelease,
      publishRelease: publishRelease,
      uploadAsset: uploadAsset
    };
  }

  var api = {
    create: create,
    normalizeRepo: normalizeRepo,
    normalizeTag: normalizeTag
  };

  global.DevDeckGitHub = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api; // allows the local Node test harness
  }
})(typeof window !== "undefined" ? window : this);
