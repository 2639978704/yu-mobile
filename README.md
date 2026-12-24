# yu-mobile

移动端的三个独立模块，不是完整应用。无需安装依赖。

- `projectEvents(projectId, fetcher, after)`：读取同源事件流，按项目筛选；保留实例以便断线后从上一条已处理事件继续。
- `completionNotice(type, data, projectId, sessions)`：仅给本项目中已知会话生成完成或失败提示。
- `servePwaAsset(baseDir, method, pathname, res)`：为调用方提供固定路由的静态资源读取器。调用方自行提供页面和资源，未提供的资源返回 404。

使用 Node.js 22+ 执行 `node --test tests/*.test.mjs`。测试使用内存响应和虚构会话，不需要设备、服务或登录。实际集成时由宿主提供同源服务和授权信息，不要把凭据写入源码。

不包含完整宿主、配对、原生客户端、PWA 入口或第三方资源。MIT。
