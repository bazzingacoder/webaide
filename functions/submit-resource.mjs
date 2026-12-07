import { Octokit } from "@octokit/rest";
import { handleSubmission } from "../lib/submissions.mjs";

export default (req, context) =>
  handleSubmission(req, {
    octokit: new Octokit({ auth: process.env.GITHUB_PAT }),
    repo: { owner: "bazzingacoder", repo: "webaide" },
    canSave: context.deploy?.context === "production",
  });
