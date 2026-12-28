# 无损与保权标签是怎么证明的

Logic Auditor（逻辑审查器）只在给出**可核验的数学证明**时才颁发「无损优化」或「保权可靠性获证」标签；证明前提不满足或规模超出精确枚举预算时，会如实标为「权衡方案」或「尚未获证（待核验）」，绝不拿近似估算冒充证明。

本页列出引擎用来发证的两条核心定理（含全部前提、完整证明与反例），以及第三条路（精确有理数枚举）。所有前提均由 [`engine.js`](./engine.js) 对术前图与术后图逐节点核验。

---

## 0. 模型与记号

- **依赖图** $G = (V, E)$：每个节点 $v \in V$ 有门类型 $\text{AND}$（任一前驱失效即失效）或 $\text{OR}$（全部前驱失效才失效）；目标集 $T \subseteq V$，可打击集 $A \subseteq V$。
- **失效传播**：给定初始失效集 $S \subseteq A$，从 $F_0 = S$ 出发逐轮迭代：
  $$F_{t+1} = F_t \cup \{v \in V \mid v \text{ 为 AND 且 } \operatorname{dep}_G(v) \cap F_t \neq \varnothing\} \cup \{v \in V \mid v \text{ 为 OR 且 } \operatorname{dep}_G(v) \neq \varnothing,\ \operatorname{dep}_G(v) \subseteq F_t\}$$
  因为节点数有限且 $F_t$ 单调不减，必在有限步到达最小不动点 $\operatorname{fail}_G(S)$（有环也必然终止）。
- **可靠性指标**：
  - 最坏情况保留曲线：$W_G(k) = \min_{S \subseteq A,\ |S| \le k} \dfrac{|T \setminus \operatorname{fail}_G(S)|}{|T|}$（$k$ 是失效数量上限，即「至多 $k$ 个」）。
  - 随机故障下的平均保留率：$E_G[Y] = \mathbb{E}\!\left[\dfrac{|T \setminus \operatorname{fail}_G(\mathbf{S})|}{|T|}\right]$。
- **严格无损优化**：必须同时满足 ① 对一切 $k$ 有 $W_{G'}(k) \ge W_G(k)$，② $E_{G'}[Y] \ge E_G[Y]$，③ 不新增结构成本（$|V'| \le |V|$ 且 $|E'| \le |E|$），并且至少消除循环或在某个精确枚举的档位上严格变好。

---

## 1. 单调改接定理（Monotone Rewiring Theorem）

支撑：**解除循环依赖（`cycle`）**、**拆分过度集中节点（`unbarrel`）**、**取消中间转发（`unhub`）** 的绿色「无损优化」标签（对应 `engine.js` 的 `monotoneRewire(c, cc)`）。

### 前提（逐节点核验）

设术前图为 $G = (V, E)$，术后图为 $G' = (V', E')$，满足：
1. 术前、术后均不含非单调覆盖边（`~>`），目标集完全相同（$T' = T$），且术后可打击集 $A' \subseteq A$；
2. 不新增节点（$V' \subseteq V$），且每个保留节点 $v \in V'$ 的门类型（AND / OR）、风险等级与故障分组不变；
3. 每个 OR 节点的直接依赖集合原封不动：$\operatorname{dep}_{G'}(v) = \operatorname{dep}_G(v)$；
4. 每个 AND 节点 $v \in V'$ 的每条术后直接依赖 $d \in \operatorname{dep}_{G'}(v)$，要么原本就是 $v$ 的直接依赖（$d \in \operatorname{dep}_G(v)$），要么原本经由某个 AND 中转节点 $h \in \operatorname{dep}_G(v)$ 间接依赖（$d \in \operatorname{dep}_G(h)$）。

### 结论

对任意术后可行初始失效集 $S \subseteq A'$，有
$$\operatorname{fail}_{G'}(S) \subseteq \operatorname{fail}_G(S).$$
由此直接推出：
- 对任意预算 $k \ge 0$，$W_{G'}(k) \ge W_G(k)$；
- 在同一随机故障模型（无论各节点独立失效还是同组共因冲击）下逐样本不降，故真实期望 $E_{G'}[Y] \ge E_G[Y]$ 必然成立，不依赖抽样精度。

### 证明

任取 $S \subseteq A'$（由前提 1，$S \subseteq A$ 在术前同样可行）。记 $F_t$ 为术后第 $t$ 轮的累计失效集，$F = \operatorname{fail}_G(S)$ 为术前最终失效集。对轮次 $t$ 作数学归纳：

- **基例**（$t = 0$）：$F_0 = S \subseteq F$，显然成立。
- **归纳步**：假设 $F_t \subseteq F$，任取第 $t+1$ 轮新失效的节点 $v \in F_{t+1} \setminus F_t$：
  - 若 $v$ 为 OR 节点：必有 $\operatorname{dep}_{G'}(v) \neq \varnothing$ 且 $\operatorname{dep}_{G'}(v) \subseteq F_t \subseteq F$。由前提 3，$\operatorname{dep}_G(v) = \operatorname{dep}_{G'}(v) \subseteq F$，因此术前 $v$ 必在最小不动点 $F$ 中。
  - 若 $v$ 为 AND 节点：存在 $d \in \operatorname{dep}_{G'}(v) \cap F_t \subseteq F$。由前提 4，分两种情形：
    - 若 $d \in \operatorname{dep}_G(v)$，则 $d \in F$ 直接导致 $v \in F$；
    - 若存在 AND 节点 $h \in \operatorname{dep}_G(v)$ 满足 $d \in \operatorname{dep}_G(h)$，则 $d \in F \Rightarrow h \in F \Rightarrow v \in F$。
- 归纳得对一切 $t$ 均有 $F_t \subseteq F$，从而 $\operatorname{fail}_{G'}(S) \subseteq \operatorname{fail}_G(S)$。$\square$

### 反例（违反前提 3：剪断 OR 门入边）

考虑：`A <- B, X [or]`、`B <- A`、`T1 <- A [target]`、`T2 <- X [target]`。术前单独失效任一节点最多丢一个目标（`A` 失效只丢 `T1`；`X` 失效只丢 `T2`，因为 `A` 仍由 `B` 支撑；`B` 失效一个也不丢），故 $W_G(1) = 1/2$。若剪断 OR 门 `A` 对 `B` 的依赖，术后 `A` 只剩单一依赖 `X`，单独失效 `X` 会同时丢掉 `T1` 和 `T2`，$W_{G'}(1)$ 由 $1/2$ 降至 $0$。引擎检测到 OR 门依赖变更后，拒绝套用定理。

---

## 2. 保权折叠定理（Weight-Preserving Folding Theorem）

支撑：**入口拆分（`split`）与按需加载（`lazy_split`）** 的「保权可靠性获证」标签（对应 `engine.js` 的 `weightedSplit()`）。这类方案一定会新增入口节点（$|V'| > |V|$），因此**绝不颁发绿色无损标签**。

### 为什么要保权

把一个目标入口 $u \in T$ 拆成 $m \ge 2$ 个独立子入口 $u_1, \dots, u_m$ 后，目标总数由 $|T|$ 变为 $|T| - 1 + m$。若按等权分数比较，分母漂移本身就会扭曲数值（例：2 个目标里拆 1 个，等权 $W(1)$ 可从 $1/2$ 看似掉到 $1/3$）。**保权口径**给其余原目标权重 $1$、给每个子入口权重 $1/m$，总权重维持 $|T|$ 不变：
$$\operatorname{score}_{G'}(S) = \sum_{t \in T \setminus \{u\}} \mathbf{1}[t \notin \operatorname{fail}_{G'}(S)] + \frac{1}{m}\sum_{j=1}^{m} \mathbf{1}[u_j \notin \operatorname{fail}_{G'}(S)].$$

### 前提（逐节点核验 `foldingGap()`）

1. 术前、术后均无非单调覆盖边（`~>`），且术后目标集恰为不相交并集 $T' = (T \setminus \{u\}) \sqcup \{u_1, \dots, u_m\}$；
2. $u$ 为术前 AND 目标；$u_1, \dots, u_m$ 为术后新增的 AND 目标且不在任何环中，每个 $u_j$ 的每条直接依赖都是 $u$ 术前经全 AND 路径可达的依赖；
3. 其余保留节点门类型不变、不增新依赖（AND 节点依赖只少不多，OR 节点依赖原封不动；原依赖 $u$ 的节点术后只依赖 $\{u_1, \dots, u_m\}$ 的非空子集）；定义折叠映射 $\pi(u_j) = u$、$\pi(v) = v\ (v \notin \{u_1, \dots, u_m\})$，要求 $\pi(A') \subseteq A$；
4. 故障模型不恶化：每个 $u_j$ 自身失效率不高于 $u$，其余节点失效率不升；开启同组冲击时，子入口不得改派到与 $u$ 不同的分组，也不得形成术前不存在的新冲击组。

### 结论

1. 对任意预算 $k \ge 0$，保权最坏保留率不降：
   $$W_{\mathrm{wt}, G'}(k) = \min_{S \subseteq A',\ |S| \le k} \frac{\operatorname{score}_{G'}(S)}{|T|} \;\ge\; W_G(k).$$
2. 若原入口 $u$ **没有任何下游节点**（纯终端入口），则保权随机期望同样不降：$E_{\mathrm{wt}, G'}[Y] \ge E_G[Y]$。

### 证明

1. **最坏底线（折叠）**：任取术后可行初始失效集 $S \subseteq A'$，令 $P = \pi(S) \subseteq A$。因多个 $u_j$ 折回同一个 $u$，必有 $|P| \le |S|$。沿术后失效波轮次归纳，可证对一切 $x \in \operatorname{fail}_{G'}(S)$ 均有 $\pi(x) \in \operatorname{fail}_G(P)$：
   - 基例：$x \in S \Rightarrow \pi(x) \in P \subseteq \operatorname{fail}_G(P)$；
   - 若子入口 $u_j$ 因某依赖 $d$ 失效，则由归纳假设 $d \in \operatorname{fail}_G(P)$，又因 $u$ 经全 AND 路径依赖 $d$，故 $\pi(u_j) = u \in \operatorname{fail}_G(P)$；
   - 保留节点 $v$ 的情形与定理一相同（若原依赖 $u$ 的 $v$ 因某个 $u_j$ 失效，则 $u = \pi(u_j) \in \operatorname{fail}_G(P)$ 同样令术前 $v$ 失效）。

   于是对每个其余目标 $t \neq u$，$t \notin \operatorname{fail}_G(P) \Rightarrow t \notin \operatorname{fail}_{G'}(S)$；对 $u$ 本身，若 $u \notin \operatorname{fail}_G(P)$，则全部 $m$ 个子入口均不失效，贡献 $m \cdot \frac{1}{m} = 1$（若 $u$ 失效，术前贡献 $0$ 而术后贡献 $\ge 0$）。故对每个 $S$ 均有 $\operatorname{score}_{G'}(S) \ge \operatorname{score}_G(P)$。因 $|P| \le |S| \le k$，两边取 $\min_{|S| \le k}$ 即得 $W_{\mathrm{wt}, G'}(k) \ge W_G(k)$。
2. **纯终端期望**：当 $u$ 无下游且故障模型不恶化时，将每次随机故障中 $u_j$ 与 $u$ 耦合在同一坏运气下，有 $\{u \text{ 存活}\} \subseteq \{u_j \text{ 存活}\}$ 对每个 $j$ 成立，其余目标不受拆分影响。由期望的线性性，
   $$E_{\mathrm{wt}, G'}[Y] = \frac{1}{|T|}\left(\sum_{t \neq u} \Pr[t \text{ 存活}] + \frac{1}{m}\sum_{j=1}^{m}\Pr[u_j \text{ 存活}]\right) \ge E_G[Y]. \qquad \square$$

### 反例（有下游合取时，保权底线不降但均值确实下降）

设入口 $u$ 被拆为 $u_1, u_2$（$m = 2$），且存在另一个目标 $w$ 原本依赖 $u$，拆分后需同时等待 $u_1, u_2$（AND 合取）。假设仅入口自身以 $10\%$ 独立失效（健康率 $0.9$）：
- 术前：$u$ 与 $w$ 的存活概率均为 $0.9$，故 $E_G[Y] = 0.9$。
- 术后：$u_1, u_2$ 各自存活概率仍为 $0.9$，但 $w$ 需同时等两者都活，存活概率降为 $0.9^2 = 0.81$；保权均值降为
  $$E_{\mathrm{wt}, G'}[Y] = \frac{1}{2}\!\left(0.81 + \frac{0.9 + 0.9}{2}\right) = 0.855 < 0.9.$$
因此引擎绝不对有下游的入口套用终端线性性，而是改走精确有理数枚举；证实下降时标为 `curve_only_ey_refuted`（保权底线不降 · 下游拉低均值），超出枚举预算时如实标为 `curve_only_ey_open`（均值待核验）。

---

## 3. 第三条路：精确有理数逐情形枚举

当候选方案不满足上述定理前提（例如图含 `~>` 非单调覆盖边，或解环剪到了 OR 门），但图的规模在精确枚举预算内时，引擎直接穷举所有故障组合：
- 每一档 $W(k)$ 逐一枚举全部组合得到精确值；
- $E[Y]$ 用无精度误差的有理数（`BigInt` 分子 / 分母）精确加权求和并做零容差比较。

只要有一项超出枚举预算，引擎绝不以 1500 轮抽样估计或启发式上界冒充证明，直接标为「尚未获证（待核验）」。

---

作者：Buyun Shentu，2026 年 12 月。引用请注明：
Buyun Shentu, "Logic Auditor: Proofs of the lossless and weight-preserving certificates", 2026. https://github.com/shentubuyun-crypto/logic-auditor/blob/main/PROOFS.md

