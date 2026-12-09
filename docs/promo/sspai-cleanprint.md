<!--
少数派 Matrix 稿件（cleanprint#10）。
- 标题（少数派限 32 字）：Cmd+P 只打出一页？把 AI 长对话存成干净的 PDF
- 利益相关声明：作者与文中产品有直接的利益相关（开发者、自家产品等）
- 标签：效率工具、浏览器、人工智能
- 已发布：https://sspai.com/post/120303（2026-12-09 PT 提交，新作者前 3 篇须经少数派人工审核后公开）
- 配图：docs/promo/sspai/ 下的 01、02、03、05 四张 PNG（由 make-screenshots.mjs 在静音无头 Chromium 里生成，运行的是仓库里真实的 src/purifier.js）
- 题图：03-cleanprint-reader.png
- 链接统一带 ?utm_source=sspai&utm_medium=article&utm_campaign=cleanprint-sspai-1，只放在文末
- 截图里的对话是为截图准备的示例页面，正文已说明
-->

# Cmd+P 只打出一页？把 AI 长对话存成干净的 PDF

和 AI 来回聊了几十轮，最后总想把结果留下来：发给同事看，存进笔记，或者打印出来对着改。可聊天网页直接按 Cmd + P，打出来的往往不是你想要的东西。

我做了一个叫 CleanPrint 的浏览器扩展来处理这件事。这篇文章先拆一下浏览器自带打印哪里不行，再说 CleanPrint 怎么做、全程不上传的边界在哪里，最后是开发里踩过的几个坑，其中一个就是在给这篇文章截图时撞上的。

## 浏览器自带打印会发生什么

为了能把过程截下来，我照着常见 AI 聊天页面的结构做了一个示例页：左边是会话列表，深色主题，对话放在一个内层滚动区域里，底部浮着输入框。内容是一段两轮问答，问的是怎么按拍摄日期批量重命名照片，回答里有一段 Python 脚本、一段命令和一张表格。

![示例页面：深色主题的 AI 聊天，对话在内层区域滚动](./sspai/01-chat-page.png)

在 Chromium 里把这个页面存成 A4 PDF，结果是这样：

![浏览器自带打印的结果：只有一页，深色背景，代码右侧被截掉，输入框压在正文上](./sspai/02-native-print-page1.png)

- 整份 PDF 只有 1 页，脚本的后半段、用法和第二轮问答全都没有；
- 深色背景原样印了出来；
- 代码长一点的行在右边被截断；
- 底部的输入框压在正文上面。

原因不复杂。很多 AI 聊天页面把 `html` 和 `body` 锁成一屏高，对话在里面一层容器里滚动，打印时浏览器只看得到这一屏。代码块在屏幕上靠横向滚动条显示长行，纸上没有滚动条，超出的部分就被裁掉了。

另外两个常见办法也各有麻烦。复制粘贴到文档里，哪句是提问、哪句是回答，代码块的格式，都得自己再整理一遍。长截图能保住样子，但得到的是图片，文字没法搜索和复制，文件也大。

## CleanPrint 怎么做

在聊天页面点一下工具栏里的 CleanPrint 图标，选「一键净化网页 / AI 对话」（弹窗可以切换中文），当前页面会被换成一个干净的阅读视图：

![CleanPrint 的阅读视图：提问和回答编成带序号的卡片，代码块带语言标签](./sspai/03-cleanprint-reader.png)

- 导航栏、侧边栏、输入框之类的界面元素都去掉，只留下对话本身；
- 每一轮提问和回答编成带序号的卡片（PROMPT #1、RESPONSE #2），谁说的一眼能分清；
- 标题、列表、表格、引用、图片保留下来，代码块加上语言标签，长行自动换行；
- 正文字号可以在 10 到 17 pt 之间调，也可以隐藏配图。

然后点「Print / Save Vector PDF」，用的是浏览器自己的打印和 PDF 引擎，所以导出的是矢量 PDF，文字可以选中、搜索和复制，不是截图拼起来的。打开 Eco 省墨模式后，代码块和卡片的深色底会换成细线边框，能省下不少墨。同一个示例页，这样导出是 3 页 A4，内容完整，下面是第 2 页：

![CleanPrint 导出的 PDF 第 2 页：省墨模式下代码块是白底细边框，长行在页内换行](./sspai/05-cleanprint-pdf-page2.png)

有一点要先说明：为了不把一段代码拆到两页上，CleanPrint 会让代码块尽量整块排在同一页。第一页剩下的空间放不下这段脚本，它就整块挪到了第二页，所以第一页下半截是空的。这是目前的取舍，代码特别长的时候会多费一点纸。

如果想把对话存进 Obsidian、Notion 或 Logseq，阅读视图里还有一个「Export .md」按钮，导出的 Markdown 文件开头带标题、来源、平台和导出时间，代码块用围栏包好，示例页导出的开头是这样的：

```markdown
---
title: "按拍摄日期批量重命名照片"
source: "http://127.0.0.1:54356/c/sample"
platform: "ChatGPT"
exported_at: "2026-12-09T20:02:19.892Z"
generator: "CleanPrint Studio v1.1.0"
---

# 按拍摄日期批量重命名照片

## Prompt #1 (You)

手机导出的几百张照片都叫 IMG_xxxx.jpg，想按拍摄时间重命名成 2026-12-09_143015.jpg 这种。……

## Response #2 (ChatGPT)
```

（`source` 是本地示例页的地址；在真实页面上导出时，这里会是那个对话页面的网址。）

## 全部在本地完成

聊天记录里常有工作内容和私人信息，所以「不上传」是我做这个扩展时最先定下来的规矩：

- 页面的整理、排版和导出都在你的浏览器里完成，你剪下或打印的内容不会离开你的设备；
- 扩展只申请 `activeTab`、`scripting` 和 `storage` 三个权限，不会预先读取你打开的任何网站，只有你点击它的时候，它才能读取当前这一个标签页；
- 没有统计、没有广告、没有追踪；
- 免费功能不联网。唯一的网络请求是 Pro 用户输入激活码时向 Gumroad 校验激活码，之后打开扩展页面时会再核对一次（退款的订单会失效）。

代码以 MIT 协议开源在 GitHub 上，不放心可以直接看。

## 开发里踩过的坑

**给这篇文章截图时，CleanPrint 自己也只打出了一页。** 示例页锁住了 `html` 和 `body` 的高度，而阅读视图是挂在 `body` 下面的，结果一样被裁成一屏。同时，页面自己写给 `pre` 和 `code` 的样式也漏进了阅读视图，省墨模式下代码块还是黑底，长行也不换行。两个问题都已经修好，并补上了测试（GitHub 上的 #11 和 #12），会随下一个版本更新到各个商店。上面那几张 CleanPrint 截图用的就是修好后的代码。

**Chrome 应用商店第一次审核没通过。** 当时的简介里把支持的六个 AI 网站名字挨个列了一遍，被判为「关键词堆砌」。现在商店简介只写「AI 对话网站」，标题里只提一个名字。

**Gemini 的回答被导出了两遍。** Gemini 的页面里，外层的 `model-response` 和里面的 `message-content` 都会被认成一条回答，同一段内容就出现了两次；它的代码块和表格又包在自定义标签里，一开始被压成了普通段落。现在只取最里层的那一个，并且会进入自定义标签里读取代码和表格。

## 免费和付费

上面写到的阅读视图、导出 PDF、导出 Markdown、省墨模式、字号和隐藏配图都是免费的，没有次数限制。

另有一个付费的 CleanPrint Pro，在 Gumroad 上一次买断，5.99 美元，目前只能用支持外币的银行卡或 PayPal 付款，还不支持微信和支付宝。Pro 多出来的是：把多个标签页里的文章或对话合并成一本带可点击目录的 PDF，四套额外的排版主题（学术衬线、瑞士网格、双栏讲义、对折小册子），以及合并打印时去掉浏览器自动加的网址和日期页眉页脚。只是想把一段对话存成 PDF 的话，用不到 Pro。

## 下载

- Firefox 附加组件：<https://addons.mozilla.org/zh-CN/firefox/addon/cleanprint-ai-chat-to-pdf/?utm_source=sspai&utm_medium=article&utm_campaign=cleanprint-sspai-1>
- Chrome 应用商店：<https://chromewebstore.google.com/detail/hhddimollfaefjikonpjepfbnnoomejb?utm_source=sspai&utm_medium=article&utm_campaign=cleanprint-sspai-1>
- Microsoft Edge 加载项：<https://microsoftedge.microsoft.com/addons/detail/niahhcohdbfbndndfabaffkojngfldag?utm_source=sspai&utm_medium=article&utm_campaign=cleanprint-sspai-1>
- 源代码（GitHub）：<https://github.com/963239327/cleanprint-ai-chat-to-pdf?utm_source=sspai&utm_medium=article&utm_campaign=cleanprint-sspai-1>

各个商店审核新版本的进度不一样，商店里的版本号可能暂时不同。用下来哪里不顺手，或者哪个 AI 网站的对话导出不对，欢迎在评论区告诉我。

**透明声明**：我是 CleanPrint 的开发者，文中产品是我自己的。这篇文章在 AI 写作助手（GitHub Copilot）的协助下完成；文中截图来自为截图准备的示例页面，在无头浏览器中运行 CleanPrint 的实际代码生成，对话内容也是示例。
