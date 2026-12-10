# Geometry Attribute Validator 验收报告

## 交付内容

- 核心组件：`src/loaders/GeometryAttributeValidator.js`
  - `GeometryAttributeValidator`：可复用、无状态校验器。
  - `validateGeometryAttributes(geometry, options)`：返回结构化结果，不抛普通输入异常。
  - `assertValidGeometryAttributes(geometry, options)`：失败时抛 `GeometryAttributeValidationError`。
  - `validateGeometryForLoading(geometry, options)`：通过后原样返回几何，适合加载管线。
  - `GeometryValidationStatus` / `GeometryValidationCode`：稳定状态与错误码。
- 加载流程接入：`src/loaders/BufferGeometryLoader.js`
  - 新增 `setGeometryValidation(options)`；默认 `null`，保持旧解析行为。
  - 启用后，`parse()` 在返回几何前执行严格策略；失败进入 loader 的 `catch → onError → manager.itemError` 可观测路径。
- 公共出口：`src/Three.Core.js` 已导出上述 API。
- 单元测试：`test/unit/src/loaders/GeometryAttributeValidator.tests.js`，已登记到 `test/unit/three.source.unit.js`。
- 性能与并发脚本：
  - `test/benchmarks/geometry-attribute-validator.js`
  - `test/benchmarks/geometry-attribute-validator.concurrent.js`
  - `test/benchmarks/geometry-attribute-validator.worker.js`
- npm 命令：
  - `npm run benchmark-geometry-validator`
  - `npm run benchmark-geometry-validator-concurrent`

## 四类判定

默认网格加载策略要求 `position`、`normal`、`uv` 存在，并以 `position.count` 为顶点数锚点：

| 输入 | `result.status` | `valid` | 稳定代码 |
| --- | --- | --- | --- |
| 完整几何 | `complete` | `true` | `GEOMETRY_ATTRIBUTES_COMPLETE` |
| 缺法线 | `missing-normal` | `false` | `GEOMETRY_MISSING_NORMAL` |
| 缺 UV | `missing-uv` | `false` | `GEOMETRY_MISSING_UV` |
| 长度不匹配 | `length-mismatch` | `false` | `GEOMETRY_ATTRIBUTE_LENGTH_MISMATCH` |

结果同时提供 `classification`、`type`、`code`、`reasonCode`、`issues`、`issueCount`、`vertexCount` 和 `truncated` 字段。

## 可靠性与资源边界

- 只读取描述符元数据（`length`、`itemSize`、`count`、`stride`、`offset` 等），不遍历顶点值，不调用 `slice`、`Array.from`、展开或构造新的 TypedArray。
- 支持普通 `BufferAttribute`、`InstancedBufferAttribute`、`InterleavedBufferAttribute`、`GLBufferAttribute` 和纯描述符对象。
- 对 `null`、非法数值、除零风险、越界交错布局、不可读 getter、Proxy 陷阱和伪造 `count/length` 均返回 `invalid` 结果或类型化错误，不逃逸异常。
- 诊断列表默认最多保留 32 条，调用方可配置但硬上限为 64；`issueCount` 保留真实问题总数，`truncated` 标记省略。
- 每次校验只创建局部结果和有界诊断对象；模块与实例没有可变校验 scratch，配置对象冻结，可被多个 worker 同时调用。
- 并发脚本使用 4 个 Node worker、每 worker 20,000 次校验、200,000 顶点，并让 worker 共享 `SharedArrayBuffer` 支撑的属性缓冲。
- 额外并发改写演练：1 个写线程对 6.4 MB 共享缓冲执行 500,000 次写入，同时 4 个校验线程各执行 20,000 次；全部通过，日志见 `artifacts/geometry-validator-concurrent-mutation.log`。

## 本机验证结果

最终日志：`artifacts/geometry-attribute-validator-final-verification.log`。

- `git diff --check`：通过。
- 新增/修改 JS 与 `package.json` 语法检查：通过。
- 注册的 QUnit 测试文件通过 Node 断言桩逐条执行：`8/8` 个测试组、共 151 次断言调用通过；其中包含 `BufferGeometryLoader.load()` 的异步 `onError` 与 `LoadingManager.itemError` 链路。
- 异步加载错误链路：data URI 缺法线夹具经 `BufferGeometryLoader.load()` 后，`onError` 收到 `GeometryAttributeValidationError`（`missing-normal`），`LoadingManager.itemError` 记录 1 次。
- 性能门禁（同一 JSON 的原 `BufferGeometryLoader.parse` 与启用校验的 parse，100 次中位数配对测量，50,000 顶点）：
  - legacy median：`1.652 ms`
  - validated median：`1.671 ms`
  - overhead ratio：`1.0111`，阈值 `1.10`，`PASS`
  - 1,000,000 顶点元数据校验中位数：约 `1146 ns`
- 并发压力：`4 workers × 20,000 = 80,000` 次校验全部成功，结果 `PASS`。
- 随机伪造描述模糊测试：`30,000` 次调用未逃逸异常，结果 `PASS`。

## 加载流程用法

```js
import { BufferGeometryLoader, GeometryAttributeValidationError } from 'three';

const loader = new BufferGeometryLoader();
loader.setGeometryValidation({}); // 默认要求 position/normal/uv 且计数一致

try {
	const geometry = await loader.loadAsync( 'model.json' );
	scene.add( new THREE.Mesh( geometry, material ) );
} catch ( error ) {
	if ( error instanceof GeometryAttributeValidationError ) {
		console.error( 'Geometry rejected before render:', error.result );
	} else {
		throw error;
	}
}
```

任意已有加载器也可以在得到几何后直接调用：

```js
import { validateGeometryForLoading } from 'three';

const geometry = validateGeometryForLoading( parsedGeometry );
```

点云或自定义管线可放宽策略：

```js
const result = validateGeometryAttributes( geometry, {
	requiredAttributes: [ 'position' ],
	enforceKnownItemSizes: false
} );
```

## 备注

当前环境初始无 `node_modules`，平台 npm 镜像在本次验证期间多次连接超时，因此未执行完整 `npm run test-unit` 与 ESLint 二进制；已使用 `node --check`、仓库测试文件的 Node 断言执行、独立性能/并发/模糊脚本覆盖关键路径。安装依赖后可运行 `npx eslint src/loaders/GeometryAttributeValidator.js src/loaders/BufferGeometryLoader.js test/unit/src/loaders/GeometryAttributeValidator.tests.js test/benchmarks/geometry-attribute-validator.js` 与 `npm run test-unit` 做仓库级复验。
