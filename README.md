# Claude Code Feishu Channel

通过飞书机器人远程控制 Claude Code。发送消息与 Claude 对话，接收回复，远程审批工具权限。

## 架构

```
飞书用户 → 飞书 WebSocket → Channel MCP Server → Claude Code (stdio)
                                                    ↓
飞书用户 ← 飞书 API ← reply tool ← Claude Code
```

## 前置要求

- Claude Code v2.1.80+
- Bun runtime
- 飞书开放平台应用凭证

## 飞书应用配置

1. 前往 [飞书开放平台](https://open.feishu.cn/app) 创建应用
2. 启用机器人能力
3. 添加权限：`im:message`、`im:message:send_as_bot`
4. 订阅事件：`im.message.receive_v1`
5. 记录 App ID 和 App Secret

## 安装

```bash
bun install
```

## 配置

在 `.mcp.json` 中填入飞书应用凭证：

```json
{
  "mcpServers": {
    "feishu": {
      "command": "bun",
      "args": ["./server.ts"],
      "env": {
        "FEISHU_APP_ID": "cli_xxx",
        "FEISHU_APP_SECRET": "your_secret"
      }
    }
  }
}
```

可选环境变量：
- `FEISHU_PROXY` - HTTP 代理地址（企业网络环境）

## 使用

### 启动

```bash
claude --dangerously-load-development-channels server:feishu
```

### 配对

首次使用需要配对：

1. 在飞书中向机器人发送任意消息
2. 机器人返回配对码
3. 在终端创建审批文件：
   ```bash
   mkdir -p ~/.claude/channels/feishu/approved
   touch ~/.claude/channels/feishu/approved/<配对码>
   ```
4. 配对成功后即可正常对话

### 对话

- 在飞书中发送消息，Claude 会收到并回复
- 当 Claude 需要执行工具时，飞书会收到权限请求
- 回复 `yes <id>` 或 `no <id>` 来批准或拒绝

## 开发

```bash
bun test          # 运行测试
bunx tsc --noEmit # 类型检查
```

## 文件说明

| 文件 | 说明 |
|------|------|
| `server.ts` | MCP 服务器入口，Channel 注册、工具、通知处理 |
| `feishu.ts` | 飞书 SDK 封装，WebSocket 监听、消息发送 |
| `access.ts` | 访问控制，配对流程、白名单管理 |
| `config.ts` | 环境配置、状态目录路径 |
