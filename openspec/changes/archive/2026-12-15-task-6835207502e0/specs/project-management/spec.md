# Spec Delta

## MODIFIED Requirements

### Requirement: First model setup is dismissible and absent after configuration

首次进入控制面板并确认用户尚无模型配置且未完成或跳过引导时，系统 SHALL 打开 `skills-first-run-v1` 首次引导，默认展示「全局 Skills」的「加载全局 Skills」候选列表，与「连接模型」并列，不要求打开 Settings、登记项目或先配置模型。用户 SHALL 能逐项勾选或全选当前筛选结果、按名称或路径搜索、按来源筛选、展开核对路径及手动重扫；切换筛选和引导面板 SHALL 保留各自未提交选择、模型表单、测试状态和仅在内存中的临时 Key。列表 SHALL 区分扫描中、无候选、无匹配及读取失败，显示发现数量和已选数量；无有效选择不得提交加载。已成功加载后 SHALL 报告实际加载数，并说明须进入项目为角色分配。

连接模型 SHALL 保留现有真实连接测试、保存默认模型和稍后设置，继续遵守原模型设置与凭据边界。保存模型 SHALL NOT 代为加载 Skills 或关闭尚未完成的 Skills 引导；Skills 操作 MUST NOT 调用模型、测试连接、提交模型草稿或持久化临时 Key。暂无候选或扫描失败时 SHALL 可重扫、切换模型或跳过。关闭或跳过引导不改未提交配置；已完成或跳过后，使用现有同源浏览器偏好边界不反复自动打开。用户已有全局模型配置或可用的既有用户级模型时，继续保留首页无自动模型弹窗和提示的行为；可由全局设置管理 Skills 或模型。

#### Scenario: Load selected global Skills without a project or model
- **WHEN** 新用户打开控制面板，使用来源和路径筛选，再在两个筛选结果中分别勾选并加载
- **THEN** 引导首屏提供真实全局候选，选择跨筛选保留，成功后反馈实际加载数、说明进项目后分配，且不启动项目、不配置模型、不分配任何角色
- **AND** 刷新或回访时不强制重开引导，仍可从 Settings 调整已加载项

#### Scenario: Connect a model before finishing Skills setup
- **WHEN** 用户已勾选候选，切到连接模型填写表单、进行真实连接测试并保存默认模型
- **THEN** 切换时原选择及未提交表单状态保持；成功保存模型后仍可完成或跳过 Skills，没有隐式提交两个面板的内容
- **AND** 默认模型按原规则一次保存并通过原 API 生效；未保存 Key 不进入浏览器持久存储

#### Scenario: Skip once and return
- **WHEN** 无模型用户看到候选、空状态或无法扫描提示后选择稍后设置或关闭引导
- **THEN** 不保存草稿、不阻塞项目管理；首页保留未配置提示及连接模型入口，入口和齿轮均可重新打开设置
- **AND** 在可保存偏好的同一浏览器同源刷新或回访时不自动弹出；若浏览器阻止保存偏好，当前页面仍可关闭并继续操作

#### Scenario: Recover from an empty or failed scan
- **WHEN** 引导显示无候选或扫描失败，用户重扫或切换到连接模型
- **THEN** 可得到当次真实扫描结果或继续配置模型，不要求先加载 Skills

#### Scenario: Save or return with a configured model
- **WHEN** 默认模型保存成功，或进入首页时已经有全局配置或可用的既有用户级模型
- **THEN** 首页不显示未配置提示、模型成功条或模型名称；齿轮仍可用，不自动进入添加项目流程
- **AND** 已打开的引导可继续完成 Skills；随后回访不自动弹出引导

#### Scenario: Unknown state is not an empty configuration
- **WHEN** 初始读取尚未完成，或配置读取失败
- **THEN** 不自动打开引导，不显示未配置提示；读取失败时可从设置查看错误并重试，项目管理仍可用
