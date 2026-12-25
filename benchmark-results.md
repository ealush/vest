## 🚀 Benchmark Results

| Suite                             | Benchmark                          | Ops/sec (Hz) | P99 (ms) | Margin of Error | Diff (Abs) | Diff (%) |
| :-------------------------------- | :--------------------------------- | :----------- | :------- | :-------------- | :--------- | :------- |
| Reconciler & History Diffing      | Reconciler (Stable List)           | **4.046**    | 267.96   | 2.87%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Full Invalidation)     | **4.217**    | 244.64   | 1.53%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Prepend Item)          | **4.278**    | 240.77   | 0.89%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Append Item)           | **4.22**     | 244.03   | 1.20%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Interleaved)           | **4.189**    | 244.27   | 0.99%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Isolate Reordering (Reverse)       | **4.205**    | 252.56   | 1.71%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Isolate Reordering (Shuffle)       | **4.228**    | 244.93   | 1.42%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Orphan GC Pressure                 | **8.209**    | 126.27   | 1.32%           | 0          | 0.00%    |
| Result Selectors & Reporting      | hasErrors (Volume)                 | **907.03**   | 2.0111   | 1.02%           | 0          | 0.00%    |
| Result Selectors & Reporting      | getErrors (Group Lookup)           | **514.72**   | 2.2687   | 0.51%           | 0          | 0.00%    |
| Result Selectors & Reporting      | Summary Generation (Large)         | **3.464**    | 296.91   | 1.05%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Pending Storm (Memory)             | **4.069**    | 255.93   | 1.97%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Resolve Storm (Throughput)         | **4.148**    | 242.64   | 0.33%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Reject Storm                       | **4.129**    | 243.39   | 0.25%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Async Race                         | **172.19**   | 8.5116   | 2.73%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | test.memo (Thrashing)              | **163.16**   | 7.5323   | 1.62%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | test.memo (Stagnation)             | **615.24**   | 2.5597   | 1.38%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | skipWhen (Active)                  | **8.912**    | 114.71   | 0.88%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | only Starvation (Early)            | **7.138**    | 145.15   | 1.89%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | only Starvation (Late)             | **7.59**     | 134.14   | 0.54%           | 0          | 0.00%    |
| VestBus & Internals               | Bus Scaling                        | **196.66**   | 9.0266   | 2.53%           | 0          | 0.00%    |
| VestBus & Internals               | State Refill                       | **125.08**   | 13.05    | 2.81%           | 0          | 0.00%    |
| Memory & Object Lifecycle         | Test Object Allocator              | **8.725**    | 118.25   | 1.49%           | 0          | 0.00%    |
| Memory & Object Lifecycle         | Garbage Collection Friendly        | **8.89**     | 113.74   | 0.54%           | 0          | 0.00%    |
| Serialization                     | Serialize (Large)                  | **135.75**   | 10.9187  | 4.14%           | 0          | 0.00%    |
| Serialization                     | Deserialize (Large)                | **83.535**   | 15.2841  | 2.88%           | 0          | 0.00%    |
| Edge Cases & Integration          | Broad Group                        | **4.38**     | 234.61   | 0.79%           | 0          | 0.00%    |
| Edge Cases & Integration          | Namespace Collision                | **4.395**    | 235.42   | 0.98%           | 0          | 0.00%    |
| Edge Cases & Integration          | Large Field Names                  | **200.96**   | 5.5781   | 0.91%           | 0          | 0.00%    |
| Edge Cases & Integration          | Large Failure Messages             | **328.66**   | 5.6201   | 2.90%           | 0          | 0.00%    |
| Complex Data Validation           | Enforce Huge String                | **287.87**   | 9.4931   | 5.72%           | 0          | 0.00%    |
| State Management                  | Serialize Large                    | **289.01**   | 6.3069   | 3.82%           | 0          | 0.00%    |
| Integration & Edge Cases          | Callback Overhead                  | **4.288**    | 237.44   | 0.58%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Reorder - Reverse)           | **114.46**   | 14.3846  | 5.13%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Reorder - Insert Middle)     | **109.9**    | 12.0082  | 2.18%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Reorder - Delete Middle)     | **116.41**   | 9.7568   | 1.08%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Key Thrashing)               | **277.13**   | 8.7782   | 4.71%           | 0          | 0.00%    |
| State Mutation & Reset            | suite.remove() (Many Fields)       | **158.66**   | 12.0886  | 3.74%           | 0          | 0.00%    |
| State Mutation & Reset            | suite.reset() (Memory Reclamation) | **8.926**    | 114.05   | 0.72%           | 0          | 0.00%    |
| Concurrency & Events              | Bus Stress                         | **4.343**    | 231.51   | 0.34%           | 0          | 0.00%    |
| Feature Coverage Matrix           | enforce matrix (small payload)     | **433.42**   | 4.0428   | 4.93%           | 0          | 0.00%    |
| Feature Coverage Matrix           | enforce matrix (larger payload)    | **809.49**   | 2.2437   | 3.07%           | 0          | 0.00%    |
| Feature Coverage Matrix           | flow control eager mode            | **323.95**   | 6.2505   | 6.48%           | 0          | 0.00%    |
| Feature Coverage Matrix           | flow control one mode              | **279.86**   | 5.5972   | 5.47%           | 0          | 0.00%    |
| Core Test Functionality           | test (High Volume, Same Name)      | **4.242**    | 253.39   | 1.91%           | 0          | 0.00%    |
| Core Test Functionality           | test (High Volume, Unique Names)   | **4.26**     | 240.55   | 1.12%           | 0          | 0.00%    |
| Nested Fields with Hooks          | depth 3 with 40 fields per level   | **11.383**   | 100.08   | 11.10%          | 0          | 0.00%    |
| Nested Fields with Hooks          | depth 4 with 60 fields per level   | **6.697**    | 152.73   | 8.12%           | 0          | 0.00%    |
| Nested Fields with Hooks          | depth 5 with 80 fields per level   | **6.048**    | 165.83   | 3.87%           | 0          | 0.00%    |
| Complex Feature Mix               | full run with feature flags        | **137.49**   | 15.1295  | 5.11%           | 0          | 0.00%    |
| Complex Feature Mix               | focused/conditional run            | **244.42**   | 8.3384   | 3.31%           | 0          | 0.00%    |
| Deep Nesting Stress               | depth 10                           | **90.81**    | 16.6743  | 3.47%           | 0          | 0.00%    |
| Deep Nesting Stress               | depth 50                           | **32.713**   | 41.4269  | 3.11%           | 0          | 0.00%    |
| Deep Nesting Stress               | depth 100                          | **20.705**   | 49.6461  | 0.60%           | 0          | 0.00%    |
| Complex Combinations & Edge Cases | High Frequency test Creation       | **193.32**   | 8.373    | 2.06%           | 0          | 0.00%    |
| Conditional isolates              | skip even indices                  | **629.18**   | 2.2402   | 3.12%           | 0          | 0.00%    |
| Conditional isolates              | omit multiples of 4                | **565.91**   | 3.1411   | 5.95%           | 0          | 0.00%    |
| Field Volume Stress               | 10 fields                          | **411.67**   | 4.8318   | 2.45%           | 0          | 0.00%    |
| Field Volume Stress               | 500 fields                         | **4.725**    | 238.79   | 3.28%           | 0          | 0.00%    |
| Field Volume Stress               | 1000 fields                        | **2.087**    | 490.12   | 0.88%           | 0          | 0.00%    |
| Dynamic each and groups           | longer list                        | **257.2**    | 6.1482   | 10.94%          | 0          | 0.00%    |

<details>
<summary>Raw Output</summary>

```
See CI logs for full output
```

</details>
