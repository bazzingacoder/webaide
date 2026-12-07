# Webaide

Webaide is a curated list of free web accessibility resources: standards, guides, checklists, testing tools, certifications, blogs and people to follow.

**Website:** [webaide.in](https://webaide.in/)

## What visitors can do

- Browse resources by category, in a grid or a list.
- Search, with suggestions while typing, and filter by one or more categories. Only categories with matching resources are shown.
- Jump straight to a category.
- Save favorites in their own browser. No account is needed.
- Share a resource on X, LinkedIn or Facebook, through the device's own share menu, or by copying its text and link.
- Share a link to a category or a filtered view.
- Report a problem with a resource or with the website.
- Switch between light and dark themes.
- Suggest a resource or send feedback.

## Suggesting a resource

Use **Suggest a resource** on the website. Webaide features resources that are:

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
| `about/`, `accessibility/`, `privacy/`, `page.js` | Information pages and their script |
| `resources.json`, `categories.json` | Content |
| `admin/` | Admin panel. `identity.js` is generated. |
| `functions/` | Netlify functions: public form, admin data and admin submissions |
| `lib/` | Rules and logic shared by the functions, the admin panel and the public site |
| `fonts/`, `images/` | Fonts with their licenses, site icons and the social sharing image |
| `tests/` | Automated tests |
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

The site has no build step. The one generated file is `admin/identity.js`; run `npm run build:identity` after updating `@netlify/identity`.

### Styles

`style.css` starts with the colors, text sizes, spacing and corners used everywhere. Change a value there to change it across the site.

### Sharing

`lib/share.mjs` builds the post text and links. X accepts text up to 280 characters, but sometimes opens an empty post, so the text is also copied. LinkedIn fills in a post only on its desktop site, through an address it does not document, so the text is also copied. Facebook accepts only a link, so the text is copied for the person to paste.

### Information pages

The About, Accessibility and Privacy pages are plain HTML. Update the privacy page whenever the site starts storing something new, and change the date at the bottom when you edit the accessibility or privacy page.

The privacy page promises that feedback is deleted within 12 months. Netlify does not do this by itself, so delete old entries under **Forms** in Netlify.

## Netlify setup

1. Connect the repository to a Netlify project, with `main` as the production branch.
2. Add an environment variable named `GITHUB_PAT`: a GitHub token limited to this repository, with read and write access to **Contents** and **Pull requests**. Never commit it.
3. Enable **Identity** and set registration to **Invite only**.
4. Invite the owner and give that user the role `admin`.
5. Open the link in the invite email and choose a password.

A fork also needs its own repository name in the files in `functions/`, and its own domain in `netlify.toml`, the HTML pages, `sitemap.xml`, `lib/share.mjs` and `lib/submissions.mjs`, and its own name, contact details and wording on the information pages.

## Security

- Admin requests need a logged-in user with the `admin` role, and changes must come from the site itself.
- The GitHub token is used only inside the functions and never reaches the browser.
- Titles, descriptions and links are escaped, so a submission cannot run code on the site.
- The admin page only runs scripts from this site, and the public page loads nothing from other servers.
- The panel only closes pull requests, and deletes branches, that the public form created.

## What changed in December 2026

- **Admin panel:** added login, resource and category editing, a submissions inbox, and publishing with a review step.
- **Data:** gave every resource a permanent ID and moved categories into their own file.
- **Filters:** headings of categories with no matching resources are now hidden, and shared links work for category names that contain commas.
- **Submission form:** added the rules, a required description, duplicate link checks, a basic spam check and clearer error messages.
- **Design:** new header, footer and home page layout, one stylesheet, and the same layout rules from small phones to large screens.
- **Sharing:** posts are filled in where the platform allows it, and copied where it does not.
- **Security:** submitted text is displayed safely, and fonts and styles are served from the site instead of other servers.
- **Accessibility:** text colors now follow the chosen theme, even when the device is set to the other one.
- **Information pages:** added About, Accessibility and Privacy pages, and removed the email field from the form.
- **Maintenance:** added automated tests and this README.

The site as it was before this work is kept on the `restore-point-2026-12-07` branch.
