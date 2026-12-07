# Webaide

Webaide is a curated list of free web accessibility resources: standards, guides, checklists, testing tools, certifications, blogs and people to follow.

**Website:** [webaide.in](https://webaide.in/)

## What visitors can do

- Browse resources by category, in a grid or a list.
- Search, with suggestions while typing, and filter by one or more categories. Only categories with matching resources are shown.
- Save favorites in their own browser. No account is needed.
- Share a resource, copy its link, or report a problem with it.
- Share a link to a filtered view.
- Switch between light and dark themes.
- Suggest a resource or send feedback.

## Suggesting a resource

Use **Suggest / Feedback** on the website. Webaide features resources that are:

- about accessibility
- free to use and in English
- not promoting a paid product or service

A suggestion needs a title, a category, a working link and a description of up to 300 characters. The form refuses links that are already listed or already waiting for review. Every suggestion is checked by a person before it is published.

## Admin panel

The site owner manages everything at `/admin/`, without editing files or using GitHub.

| Screen | What it does |
| --- | --- |
| **Resources** | Search, filter, add, edit and delete resources, or move several to another category. Warns about repeated links. |
| **Categories** | Add, rename, reorder and merge categories, and change their icon and color. Empty categories can be deleted. |
| **Submissions** | Check and approve suggestions from the public form, or reject them. |
| **Review and publish** | Lists every change with an Undo button, then publishes them together. |

Things to know:

- Edits are a draft on the page until you choose **Publish changes**. Closing or reloading the page loses the draft.
- Each publish is one commit on `main` and one Netlify deploy, so it helps to publish several edits together.
- Approving a submission adds it to the draft. Rejecting one takes effect straight away and does not deploy the site.
- A submission's pull request is closed and its branch deleted when it is published or rejected.
- Links that people shared for a renamed or merged category keep working.
- If the published data changed after you opened the panel, publishing stops instead of overwriting it.

## How it works

Webaide is plain HTML, CSS and JavaScript on Netlify. There is no database: the content is two JSON files in this repository.

1. The public page loads `categories.json` and `resources.json` and builds the list in the browser.
2. The public form calls a Netlify function, which checks the suggestion and opens a pull request from a `submission-…` branch.
3. The admin panel logs in with Netlify Identity. Its functions check the login and the `admin` role on every request, then read and save through the GitHub API.

### Files

| Path | Purpose |
| --- | --- |
| `index.html`, `script.js`, `style.css` | Public website |
| `resources.json`, `categories.json` | Content |
| `admin/` | Admin panel. `identity.js` is generated. |
| `functions/` | Netlify functions: public form, admin data and admin submissions |
| `lib/` | Rules and logic shared by the functions and the admin panel |
| `tests/` | Automated tests |
| `tailwind.input.css`, `tailwind.config.js` | Source for the generated `tailwind.css` |
| `netlify.toml` | Functions folder, redirect and security headers |

### Data format

A resource:

```json
{
    "id": "r-example",
    "categoryId": "guides",
    "Resource Text": "Title shown on the card",
    "URL": "https://example.com/",
    "Description": "One short sentence about what it offers."
}
```

A category:

```json
{
    "id": "guides",
    "name": "Guides & Cheat Sheets",
    "icon": "book",
    "color": "#f59e0b",
    "aliases": []
}
```

- IDs are permanent. Change a category's `name`, never its `id`.
- `aliases` holds old names and IDs, so older shared links still work. The admin panel fills it in.
- Categories appear on the website in the order they have in the file.

## Development

You need [Node.js](https://nodejs.org/) 22.12 or newer.

```sh
git clone https://github.com/bazzingacoder/webaide.git
cd webaide
npm install
npm test
```

To view the public site, serve the folder with any static web server, for example:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000/>. The form and the admin panel need Netlify, so try those on a pull request's Deploy Preview. Previews read the real data, but never save changes or send submissions.

Some files are generated and committed, because the site has no build step on Netlify. Rebuild them after changing their source:

| Command | Run it after |
| --- | --- |
| `npm run build:css` | using new Tailwind classes in `index.html` or `script.js` |
| `npm run build:identity` | updating `@netlify/identity` |

## Netlify setup

1. Connect the repository to a Netlify project, with `main` as the production branch.
2. Add an environment variable named `GITHUB_PAT`: a GitHub token limited to this repository, with read and write access to **Contents** and **Pull requests**. Never commit it.
3. Enable **Identity** and set registration to **Invite only**.
4. Invite the owner and give that user the role `admin`.
5. Open the link in the invite email and choose a password.

A fork also needs its own repository name in the files in `functions/`, and its own domain in `netlify.toml`, `index.html`, `sitemap.xml` and `lib/submissions.mjs`.

## Security

- Admin requests need a logged-in user with the `admin` role, and changes must come from the site itself.
- The GitHub token is used only inside the functions and never reaches the browser.
- Titles, descriptions and links are escaped, so a submission cannot run code on the site.
- The admin page only runs scripts from this site, and the public page loads no scripts from other servers.
- The panel only closes pull requests, and deletes branches, that the public form created.

## What changed in December 2026

- **Admin panel:** added login, resource and category editing, a submissions inbox, and publishing with a review step.
- **Data:** gave every resource a permanent ID and moved categories into their own file.
- **Filters:** headings of categories with no matching resources are now hidden, and shared links work for category names that contain commas.
- **Submission form:** added the rules, a required description, duplicate link checks, a basic spam check and clearer error messages.
- **Security:** submitted text is displayed safely, and Tailwind is served from the site instead of another server.
- **Accessibility:** text colors now follow the chosen theme, even when the device is set to the other one.
- **Maintenance:** added automated tests and this README.

The site as it was before this work is kept on the `restore-point-2026-12-07` branch.
