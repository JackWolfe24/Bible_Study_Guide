# Publish to GitHub Pages — Step-by-Step

Your Bible study guide is ready to publish. This walks you through it from start to finish. No software to install — everything happens in your web browser. Plan on about 10 minutes.

When you're done, your family will be able to open the site at a URL like:

`https://yourusername.github.io/bible-study-guide/`

---

## Step 1 — Create the repository

1. Go to **https://github.com/new** (sign in if asked).
2. **Repository name:** type `bible-study-guide` (lowercase, no spaces). This becomes part of your URL.
3. **Description** (optional): "Interactive Catholic Bible study guide — companion to the Ignatius Study Bible."
4. **Public** is selected — leave it that way. (GitHub Pages needs this on the free plan.)
5. **Do NOT** check "Add a README file." Your folder already has one. Adding it on GitHub would create a conflict.
6. Click the green **Create repository** button.

You'll land on an empty repository page with setup instructions. Ignore those instructions — we're going to upload files instead.

---

## Step 2 — Upload your files

1. On that empty repository page, look for the link that says **"uploading an existing file"** (it's in the middle of the page). Click it.

   *(If you don't see it, click the **Add file** dropdown near the top of the page and choose **Upload files**.)*

2. A drag-and-drop area appears that says "Drag files here to add them to your repository."

3. Open File Explorer in another window and navigate to:
   `C:\Users\wolfeja\OneDrive - Horizon Technology.biz\Documents\Claude\Projects\Bible Study Guide\`

4. **Select everything inside that folder** (Ctrl+A) — all the HTML files, `basilica.css`, `reader.js`, `readability.js`, `README.md`, `.nojekyll`, AND the `images` subfolder.

5. **Drag the selection** onto the GitHub upload box.

   *Important:* drag the contents, not the parent "Bible Study Guide" folder itself. GitHub should show roughly 40 items queuing up (including the contents of `images/`). Wait until they all finish uploading — you'll see progress bars.

6. Scroll to the bottom. In the **Commit changes** box, type a short message like `Initial upload` and click **Commit changes**.

You'll land on your repository's main page. You should see your `index.html`, `matthew-01.html`, etc., listed.

---

## Step 3 — Turn on GitHub Pages

1. On your repository page, click the **Settings** tab (top right area, gear icon).
2. In the left sidebar, scroll down and click **Pages**.
3. Under **Build and deployment** → **Source**, make sure **Deploy from a branch** is selected.
4. Under **Branch**, the dropdown probably says "None." Change it to **main** (or **master**, whichever appears). Leave the folder dropdown on `/ (root)`.
5. Click **Save**.

GitHub will now build your site. A green banner appears at the top of the Pages settings saying something like *"Your site is live at https://yourusername.github.io/bible-study-guide/"* — but the first build takes **1 to 3 minutes**, so refresh the page if it's not there yet.

---

## Step 4 — Test it

1. Click the URL shown on the Pages settings page (or visit `https://yourusername.github.io/bible-study-guide/`).
2. You should see your New Testament hub page.
3. Click into **Matthew** → **Chapter 1**. Check that images load and the table of contents on the side works.

If you see a 404, wait another minute and reload — the first build can be slow.

---

## Step 5 — Share with your family

Just send them the link:

`https://yourusername.github.io/bible-study-guide/`

They don't need a GitHub account, an app, or a login. It works on phones, tablets, and computers. Bookmarkable. Free forever.

---

## Updating the site later

Whenever I build a new chapter for you, you'll need to upload the new/changed files to GitHub. The process is the same as Step 2:

1. Go to your repository on github.com.
2. Click **Add file → Upload files**.
3. Drag the new or updated files in.
4. At the bottom, type a commit message like `Add Matthew 5` and click **Commit changes**.

GitHub Pages automatically rebuilds within a minute or two. Your family doesn't need to do anything — the URL stays the same, and the next time they visit they'll see the new content.

**Tip:** if you're updating a file (like `reader.js` after adding pronunciations), you can upload the new version with the same filename. GitHub will overwrite the old one and ask you to confirm in the commit message.

---

## Troubleshooting

**"The site didn't load — I see a 404 page."**
Wait 2–3 minutes after enabling Pages and refresh. First builds are slow. After that, builds are usually under a minute.

**"Images are broken."**
Make sure you uploaded the `images` folder (not just loose images). On your repository page you should see an `images/` row in the file list.

**"I see the README, not the Bible study."**
Visit the URL with `/` on the end, or click `index.html` from the file list. GitHub Pages serves `index.html` as the homepage automatically once Pages is enabled — give it a minute if it's not showing yet.

**"I want to use my own domain name."**
On the Pages settings page there's a "Custom domain" field. You'll also need to configure DNS at your domain registrar. Ask me when you're ready and I'll walk you through it.

---

That's it. Once you have the live URL, save it somewhere — that's the only thing your family ever needs to know.
