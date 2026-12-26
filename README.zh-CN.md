# OldTab

[English](README.md) · [自动化测试](https://github.com/shenwen2000/oldtab/actions/workflows/ci.yml) · [MIT 许可](LICENSE)

**新版本上线时，用户可能还在旧页面里写东西。**

用户打开 A 版开始写草稿，你部署了 B 版。此时用户第一次点击「预览」，旧页面仍要加载 A 版的 JS 文件。文件已经下线，刷新虽然能救回页面，刚才写的文字或点击的动作却可能丢了。

OldTab 在同一个本机地址提供两份静态构建。在 Playwright 测试中插入一次 `await deploy.swap()`，即可替换服务器上的版本，同时保留当前标签页、历史记录和浏览器存储。最后用真实页面断言判断用户能否继续操作。

![OldTab 的旧预览模块返回 404，B 版恢复了草稿和预览](docs/oldtab-zh.png)

## 一分钟试用

准备 Node.js **22.12 或更新版本**。下面这条命令会下载 GitHub 主分支的当前版本并运行本地演示。

```sh
npx https://github.com/shenwen2000/oldtab/archive/refs/heads/main.tar.gz demo
```

也可以先克隆仓库再运行，无须安装演示依赖或登录。

```sh
git clone https://github.com/shenwen2000/oldtab.git
cd oldtab
node bin/oldtab.js demo
```

打开终端打印的地址，修改草稿，点「发布 B」，再点「预览草稿」。切换策略会打开新的示例页面。控制页和编辑器各用一个本地端口，编辑器的 A、B 两版始终共用同一个地址。

| 示例策略 | A 版预览模块 | 草稿 | 第一次点击 |
| --- | --- | --- | --- |
| 只刷新页面 | 404 | 丢失 | 丢失 |
| 保留草稿 | 404 | 保留 | 丢失 |
| 恢复草稿与预览 | 404 | 保留 | 打开 B 版预览 |
| 保留旧资源 | 200 | 保留 | 打开 A 版预览 |

恢复逻辑由示例应用实现。OldTab 负责切换可访问的文件，不会自动重试你的应用里的操作。

## 接入现有项目

在测试项目里直接从 GitHub 安装。如果你已经有兼容的 Playwright Test，可以沿用原来的版本。

```sh
npm install -D @playwright/test https://github.com/shenwen2000/oldtab/archive/refs/heads/main.tar.gz
npx playwright install chromium
```

需要固定版本时，把链接中的 `refs/heads/main` 换成指定提交的 SHA，再提交锁文件。

1. 将上一版构建放进 `dist-a/`，待发布构建放进 `dist-b/`。各自需要一份 `index.html`。测试期间保持目录内容不变。
2. 选择两版之间文件名发生变化、首次操作时才加载的模块。切换前避免预加载它。
3. 将下面的示例保存为 `tests/deploy.spec.ts`，按实际页面修改选择器。

```ts
import { test, expect } from 'oldtab/playwright'

test.use({ oldtab: { from: 'dist-a', to: 'dist-b', spa: true } })

test('发版后，单击一次预览仍能看到原来的草稿', async ({ page, deploy }) => {
  const note = '周五上线新版编辑器'
  await page.goto(deploy.url)
  await page.getByLabel('草稿').fill(note)

  await deploy.swap()
  await page.getByRole('button', { name: '预览' }).click()

  await expect(page.getByTestId('preview')).toHaveText(note)
  await expect(page.getByLabel('草稿')).toHaveValue(note)
})
```

运行 `npx playwright test tests/deploy.spec.ts`。仓库里的 [Vite 实例](tests/vite.spec.ts) 会现场构建两个版本。[fixture 测试](tests/deployment.spec.ts) 还演示了如何把 `oldtabFixtures` 加到已有的自定义测试中。

### 四种对照

在 `oldtab` 配置里设置 `scenario`，同一条测试就能覆盖不同的部署方式。

| 参数 | 切换前 | 切换后 | 用途 |
| --- | --- | --- | --- |
| `before` | A | A | 确认旧版本本身能完成操作 |
| `after` | B | B | 确认新用户打开 B 版能完成操作 |
| `replace`（默认） | A | B | 检查旧文件下线的影响 |
| `retain` | A | B，找不到的资源尝试从 A 读取 | 评估暂时保留旧资源能否解决问题 |

如果只有 `replace` 失败，优先检查被移除的文件。`retain` 只回退非文档请求的非 HTML 文件。相同路径两版都有时优先使用 B。

### 读报告

`deploy.report()` 返回当前的服务器记录副本。每条请求列出路径、切换阶段、HTTP 状态码、当时部署的版本和实际提供文件的版本。Playwright 在测试结束时附加 **oldtab.json**，补充同源页面的完整导航和刷新计数。页面切换太快时可能显示 `unknown`。

- `removed` 表示 A 中存在、被 B 移除且返回 404 的静态资源。
- `retained` 表示切换后从 A 版补回的文件。
- `missing` 表示挂载路径内的其他 404。

测试意外失败时，终端会显示简报，例如 `[OldTab] replace · swap completed · reloads: 1 · removed: /assets/preview-OLD.js`。

是否恢复成功由业务断言判断。若团队要求旧资源也不能返回 404，再加 `expect(deploy.report().removed).toEqual([])`。服务器日志省略查询串、片段、请求头、正文和表单值。分享之前仍应检查 URL 路径是否包含私人数据。

## 手动切换或配合其他测试框架

在克隆的仓库里运行以下命令，打开输出的地址。在终端按一次回车切到 B，之后按回车查看文件摘要。按 Ctrl+C 停止服务。

```sh
node bin/oldtab.js serve ./dist-a ./dist-b --spa --port 4173
```

已安装包的项目可以用 `npx oldtab serve ./dist-a ./dist-b`。加 `--retain` 保留旧资源，或用 `--base /app/` 匹配构建时指定的公开路径。

核心模块只使用 Node 内置模块。两个入口都支持 ESM 的 `import` 和 CommonJS 的 `require`。

```js
import { createDeployment } from 'oldtab'

const deploy = await createDeployment({ from: 'dist-a', to: 'dist-b' })
try {
  // 用自己的浏览器驱动打开 deploy.url
  await deploy.swap()
  // 在原标签页继续操作后读取记录
  console.log(deploy.report())
} finally {
  await deploy.close()
}
```

| 参数 | 默认值 | 用途 |
| --- | --- | --- |
| `from`、`to` | 必填 | 两个静态构建目录，可用绝对路径或相对于工作目录的路径 |
| `scenario` | `replace` | 选择上面的四种对照之一 |
| `basePath` | `/` | 挂载前缀，例如 `/app/`。工具不会改写打包产物 |
| `spa` | `false` | 无扩展名的文档导航未命中时返回 index.html |
| `assetMaxAge` | `0` | 非 HTML 资源的缓存秒数。0 表示 `no-store`。HTML 始终使用 `no-store` |
| `port` | `0` | 默认在 127.0.0.1 动态分配端口。并行测试建议保持默认 |

实例提供 `origin`、包含挂载前缀的 `url`、`activeBuild`、单次 `swap()`、`report()` 和可重复调用的 `close()`。使用 fixture 时自动关闭。切换前已接收的请求由当时的版本处理完。

## 适用范围

- 使用可信、内容固定的静态构建目录。隐藏文件和符号链接会被跳过。此工具不模拟后端、CDN、代理、SSR 或 Service Worker。
- 缓存、Service Worker、预加载和 Playwright 的路由拦截可能导致请求根本没有到达服务器。先看日志再判断原因。
- 恢复行为由应用决定。示例只恢复只读预览，不能照搬到支付、下单等写操作。
- 本地静态服务支持 GET 和 HEAD，未实现分段请求、生产环境重定向或响应压缩。

[贡献指南](CONTRIBUTING.md) · [Vite 问题复现](https://github.com/vitejs/vite/issues/11804) · [加载失败处理](https://vite.dev/guide/build.html#load-error-handling)
