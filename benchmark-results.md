## 🚀 Benchmark Results

| Suite                             | Benchmark                          | Ops/sec (Hz) | P99 (ms) | Margin of Error | Diff (Abs) | Diff (%) |
| :-------------------------------- | :--------------------------------- | :----------- | :------- | :-------------- | :--------- | :------- |
| Reconciler & History Diffing      | Reconciler (Stable List)           | **5.089**    | 232.86   | 5.35%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Full Invalidation)     | **4.752**    | 227.58   | 3.68%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Prepend Item)          | **5.036**    | 204.42   | 1.55%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Append Item)           | **4.838**    | 214.58   | 2.63%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Interleaved)           | **4.994**    | 225.17   | 3.78%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Isolate Reordering (Reverse)       | **5.037**    | 206.72   | 2.25%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Isolate Reordering (Shuffle)       | **4.859**    | 212.89   | 1.30%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Orphan GC Pressure                 | **10.099**   | 105.94   | 2.76%           | 0          | 0.00%    |
| Result Selectors & Reporting      | getErrors (Group Lookup)           | **567.6**    | 2.126    | 0.86%           | 0          | 0.00%    |
| Result Selectors & Reporting      | Summary Generation (Large)         | **3.714**    | 314.74   | 6.21%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Pending Storm (Memory)             | **5.168**    | 199.91   | 1.49%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Resolve Storm (Throughput)         | **5.117**    | 207.99   | 2.26%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Reject Storm                       | **4.999**    | 213.26   | 3.52%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Async Race                         | **245.41**   | 5.6038   | 2.38%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | test.memo (Thrashing)              | **220.44**   | 5.5882   | 1.83%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | test.memo (Stagnation)             | **832.42**   | 1.7341   | 1.00%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | skipWhen (Active)                  | **10.934**   | 98.4217  | 2.87%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | only Starvation (Early)            | **9.428**    | 108.8    | 1.69%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | only Starvation (Late)             | **9.433**    | 109.13   | 1.74%           | 0          | 0.00%    |
| VestBus & Internals               | Bus Scaling                        | **284.8**    | 4.4936   | 1.83%           | 0          | 0.00%    |
| VestBus & Internals               | State Refill                       | **167.14**   | 9.9585   | 3.00%           | 0          | 0.00%    |
| Memory & Object Lifecycle         | Test Object Allocator              | **10.85**    | 96.9963  | 2.53%           | 0          | 0.00%    |
| Memory & Object Lifecycle         | Garbage Collection Friendly        | **10.669**   | 102.3    | 4.15%           | 0          | 0.00%    |
| Serialization                     | Serialize (Large)                  | **145.83**   | 8.5921   | 1.81%           | 0          | 0.00%    |
| Serialization                     | Deserialize (Large)                | **98.753**   | 11.9739  | 1.71%           | 0          | 0.00%    |
| Edge Cases & Integration          | Broad Group                        | **4.949**    | 212.23   | 2.64%           | 0          | 0.00%    |
| Edge Cases & Integration          | Namespace Collision                | **5.181**    | 203.73   | 2.30%           | 0          | 0.00%    |
| Edge Cases & Integration          | Large Field Names                  | **284.21**   | 4.2111   | 1.42%           | 0          | 0.00%    |
| Edge Cases & Integration          | Large Failure Messages             | **500.94**   | 3.7775   | 3.10%           | 0          | 0.00%    |
| Complex Data Validation           | Enforce Huge String                | **314.17**   | 6.4246   | 3.12%           | 0          | 0.00%    |
| State Management                  | Serialize Large                    | **288.77**   | 5.6847   | 2.99%           | 0          | 0.00%    |
| Integration & Edge Cases          | Callback Overhead                  | **4.725**    | 231.23   | 3.39%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Reorder - Reverse)           | **173.99**   | 10.2438  | 4.51%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Reorder - Insert Middle)     | **175.2**    | 8.6581   | 2.18%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Reorder - Delete Middle)     | **181.97**   | 9.6018   | 2.30%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Key Thrashing)               | **401.56**   | 3.233    | 1.40%           | 0          | 0.00%    |
| State Mutation & Reset            | suite.remove() (Many Fields)       | **219.37**   | 7.8141   | 2.84%           | 0          | 0.00%    |
| State Mutation & Reset            | suite.reset() (Memory Reclamation) | **11.129**   | 94.0772  | 2.16%           | 0          | 0.00%    |
| Concurrency & Events              | Bus Stress                         | **5.022**    | 210.39   | 3.66%           | 0          | 0.00%    |
| Feature Coverage Matrix           | enforce matrix (small payload)     | **698.79**   | 3.6836   | 5.10%           | 0          | 0.00%    |
| Feature Coverage Matrix           | flow control eager mode            | **551.92**   | 4.4296   | 8.17%           | 0          | 0.00%    |
| Feature Coverage Matrix           | flow control one mode              | **379.66**   | 7.5689   | 9.23%           | 0          | 0.00%    |
| Core Test Functionality           | test (High Volume, Same Name)      | **5.256**    | 199.11   | 1.78%           | 0          | 0.00%    |
| Core Test Functionality           | test (High Volume, Unique Names)   | **5.235**    | 195.23   | 0.88%           | 0          | 0.00%    |
| Nested Fields with Hooks          | depth 3 with 40 fields per level   | **17.009**   | 69.6325  | 13.84%          | 0          | 0.00%    |
| Nested Fields with Hooks          | depth 4 with 60 fields per level   | **9.321**    | 111.71   | 16.46%          | 0          | 0.00%    |
| Nested Fields with Hooks          | depth 5 with 80 fields per level   | **7.479**    | 135.94   | 21.24%          | 0          | 0.00%    |
| Complex Feature Mix               | full run with feature flags        | **233.69**   | 10.0925  | 4.57%           | 0          | 0.00%    |
| Complex Feature Mix               | focused/conditional run            | **369.7**    | 6.4286   | 3.28%           | 0          | 0.00%    |
| Deep Nesting Stress               | depth 10                           | **151.42**   | 11.1811  | 3.39%           | 0          | 0.00%    |
| Deep Nesting Stress               | depth 50                           | **52.407**   | 28.7757  | 2.25%           | 0          | 0.00%    |
| Deep Nesting Stress               | depth 100                          | **30.797**   | 37.6871  | 1.84%           | 0          | 0.00%    |
| Complex Combinations & Edge Cases | High Frequency test Creation       | **270.49**   | 4.5792   | 1.71%           | 0          | 0.00%    |
| Field Volume Stress               | 10 fields                          | **791.82**   | 2.721    | 2.00%           | 0          | 0.00%    |
| Field Volume Stress               | 500 fields                         | **6.369**    | 187.13   | 5.63%           | 0          | 0.00%    |
| Field Volume Stress               | 1000 fields                        | **2.672**    | 395.67   | 1.99%           | 0          | 0.00%    |
| Dynamic each and groups           | longer list                        | **454.36**   | 6.8802   | 9.91%           | 0          | 0.00%    |

<details>
<summary>Raw Output</summary>

```
See CI logs for full output
```

</details>
