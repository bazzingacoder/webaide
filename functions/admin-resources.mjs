import { getUser, verifyRequestOrigin } from "@netlify/identity";
import { Octokit } from "@octokit/rest";
import { handleAdminRequest } from "../lib/admin-api.mjs";

export default (req, context) =>
  handleAdminRequest(req, {
    getUser,
    verifyOrigin: verifyRequestOrigin,
    octokit: new Octokit({ auth: process.env.GITHUB_PAT }),
    repo: { owner: "bazzingacoder", repo: "webaide" },
    // Preview copies of the site can read the data but never change it.
    canSave: context.deploy?.context === "production",
  });

export const config = { path: "/api/admin/resources" };
