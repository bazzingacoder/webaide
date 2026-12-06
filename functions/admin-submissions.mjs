import { getUser, verifyRequestOrigin } from "@netlify/identity";
import { Octokit } from "@octokit/rest";
import { handleSubmissionsRequest } from "../lib/admin-api.mjs";

export default (req, context) =>
  handleSubmissionsRequest(req, {
    getUser,
    verifyOrigin: verifyRequestOrigin,
    octokit: new Octokit({ auth: process.env.GITHUB_PAT }),
    repo: { owner: "bazzingacoder", repo: "webaide" },
    // Preview copies of the site can read submissions but never close them.
    canSave: context.deploy?.context === "production",
  });

export const config = { path: "/api/admin/submissions" };
