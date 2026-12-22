---
title: Embed examples
description: Show live, editable Sinth examples on your own website, blog or documentation.
---

# Embed examples

Any website can show a Sinth example that visitors can edit and run. The code is compiled in the visitor's browser by the real compiler. No account or key is needed, and nothing is stored.

The quickest way: open the [playground](https://sinth.yannosay.com/playground), write your example, click **Embed** and copy the snippet.

## The element

```html
<script async src="https://sinth.yannosay.com/embed.js"></script>

<sinth-embed theme="auto" height="360">
  <script type="text/sinth">
    var num count = 0

    Main {
      Button(onClick: count += 1) { "Clicked " + count }
    }
  </script>
</sinth-embed>
```

Load the script once per page, then use the element as often as you like. Frames load when they come near the visible part of the page.

| Attribute | Default | |
|---|---|---|
| `view` | `split` | `split` for code and result, `preview` or `code` for one of them |
| `theme` | `dark` | `dark`, `light` or `auto` (follows the visitor's system). For the editor; the result has the colors of your code |
| `accent` | | Accent color as hex, like `#0a7d5a` |
| `look` | `plain` | [Look](../components/sinth-ui.md#looks) of `sinth:ui` in the result: `plain`, `facet`, `clear` or `frosted` |
| `title` | `index.sinth` | File name in the bar |
| `tabs` | all | Tabs of the result: any of `preview,html,js,css,console`. With one, the tabs are hidden |
| `size` | `13.5` | Font size of the code in pixels, 10 to 24 |
| `bar` | `true` | `false` hides the top bar |
| `readonly` | `false` | `true` keeps visitors from editing |
| `height` | `420` | Pixels, or any CSS length like `60vh` |
| `src` | | Address of a `.sinth` file to load instead of the code inside. A file on another domain needs CORS |
| `code` | | The code as an attribute, for templates that cannot write a script tag |
| `label` | `Sinth example` | Name of the frame for screen readers |

You can change attributes at any time, for example when your site switches to dark mode. Style the box itself, such as its border and corners, with CSS on `sinth-embed`.

## Read and set the code

```js
const embed = document.querySelector("sinth-embed");

embed.code = 'Main { P { "Hello" } }';
embed.addEventListener("sinth-change", e => console.log(e.detail.code));
embed.addEventListener("sinth-compile", e => console.log(e.detail.ok, e.detail.error));
```

`sinth-change` fires when the code changes, `sinth-compile` after each compile. That is enough for exercises that check an answer.

## Without a script

Where scripts are not allowed, use a frame. The options are the same, in the address. The code is in the part after `#`, which browsers do not send to the server. The **Embed** button of the playground creates it.

```html
<iframe src="https://sinth.yannosay.com/embed?view=preview&theme=light#code=..." title="Sinth example" loading="lazy"></iframe>
```

## Security and privacy

- The frame has the origin of the Sinth website, so it cannot read your page. The code in the result runs in a second, sandboxed frame without access to either site.
- With a Content Security Policy, allow `https://sinth.yannosay.com` in `script-src` and `frame-src`.
- The visitor's browser loads the frame from `sinth.yannosay.com`, so that server sees their IP address. Mention it in your privacy policy if you need to. Examples that import npm packages also load them from `esm.sh`.
- For components from your own project, [build them as web components](../components/custom-elements.md) and host them yourself.
