## 🚀 Benchmark Results

| Suite                             | Benchmark                          | Ops/sec (Hz) | P99 (ms) | Margin of Error | Diff (Abs) | Diff (%) |
| :-------------------------------- | :--------------------------------- | :----------- | :------- | :-------------- | :--------- | :------- |
| Reconciler & History Diffing      | Reconciler (Stable List)           | **6.375**    | 173.42   | 3.27%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Full Invalidation)     | **6.667**    | 152.81   | 0.74%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Prepend Item)          | **6.535**    | 158.5    | 2.06%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Append Item)           | **6.668**    | 158.76   | 1.60%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Interleaved)           | **6.712**    | 151.67   | 0.53%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Isolate Reordering (Reverse)       | **6.719**    | 151.44   | 0.55%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Isolate Reordering (Shuffle)       | **6.689**    | 151.9    | 0.44%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Orphan GC Pressure                 | **13.5**     | 77.4366  | 1.17%           | 0          | 0.00%    |
| Result Selectors & Reporting      | getErrors (Group Lookup)           | **772.9**    | 1.5475   | 0.50%           | 0          | 0.00%    |
| Result Selectors & Reporting      | Summary Generation (Large)         | **5.408**    | 187.49   | 0.40%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Pending Storm (Memory)             | **6.684**    | 152.53   | 0.78%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Resolve Storm (Throughput)         | **6.671**    | 151.94   | 0.54%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Reject Storm                       | **6.612**    | 153.75   | 0.44%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Async Race                         | **323.23**   | 4.4442   | 2.37%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | test.memo (Thrashing)              | **303.5**    | 4.2763   | 1.56%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | skipWhen (Active)                  | **14.386**   | 73.665   | 1.65%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | only Starvation (Early)            | **12.089**   | 86.0833  | 1.39%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | only Starvation (Late)             | **12.306**   | 83.1053  | 0.74%           | 0          | 0.00%    |
| VestBus & Internals               | Bus Scaling                        | **363.27**   | 3.5715   | 1.32%           | 0          | 0.00%    |
| VestBus & Internals               | State Refill                       | **221.49**   | 6.5756   | 2.08%           | 0          | 0.00%    |
| Memory & Object Lifecycle         | Test Object Allocator              | **14.608**   | 72.5475  | 1.53%           | 0          | 0.00%    |
| Memory & Object Lifecycle         | Garbage Collection Friendly        | **14.712**   | 68.3727  | 0.24%           | 0          | 0.00%    |
| Serialization                     | Serialize (Large)                  | **189.34**   | 9.1105   | 2.02%           | 0          | 0.00%    |
| Serialization                     | Deserialize (Large)                | **131.52**   | 8.2535   | 0.78%           | 0          | 0.00%    |
| Edge Cases & Integration          | Broad Group                        | **6.782**    | 150.91   | 0.80%           | 0          | 0.00%    |
| Edge Cases & Integration          | Namespace Collision                | **6.866**    | 149.39   | 0.72%           | 0          | 0.00%    |
| Edge Cases & Integration          | Large Field Names                  | **370.04**   | 3.0934   | 0.98%           | 0          | 0.00%    |
| Edge Cases & Integration          | Large Failure Messages             | **632.5**    | 2.5277   | 2.27%           | 0          | 0.00%    |
| Complex Data Validation           | Enforce Huge String                | **450.52**   | 4.2276   | 2.22%           | 0          | 0.00%    |
| State Management                  | Serialize Large                    | **398.76**   | 2.9172   | 0.93%           | 0          | 0.00%    |
| Integration & Edge Cases          | Callback Overhead                  | **6.654**    | 154.71   | 0.80%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Reorder - Reverse)           | **223.51**   | 7.3761   | 3.38%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Reorder - Insert Middle)     | **207.74**   | 6.2492   | 1.30%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Reorder - Delete Middle)     | **202.23**   | 12.1107  | 5.86%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Key Thrashing)               | **519.59**   | 2.4827   | 0.98%           | 0          | 0.00%    |
| State Mutation & Reset            | suite.remove() (Many Fields)       | **253.57**   | 9.2714   | 4.46%           | 0          | 0.00%    |
| State Mutation & Reset            | suite.reset() (Memory Reclamation) | **13.818**   | 74.0536  | 0.62%           | 0          | 0.00%    |
| Concurrency & Events              | Bus Stress                         | **6.559**    | 156.83   | 0.91%           | 0          | 0.00%    |
| Feature Coverage Matrix           | enforce matrix (small payload)     | **950.54**   | 2.11     | 3.79%           | 0          | 0.00%    |
| Feature Coverage Matrix           | flow control eager mode            | **686.94**   | 3.3508   | 6.63%           | 0          | 0.00%    |
| Feature Coverage Matrix           | flow control one mode              | **537.01**   | 4.3021   | 7.03%           | 0          | 0.00%    |
| Core Test Functionality           | test (High Volume, Same Name)      | **6.233**    | 164.35   | 1.43%           | 0          | 0.00%    |
| Core Test Functionality           | test (High Volume, Unique Names)   | **6.382**    | 159.76   | 0.70%           | 0          | 0.00%    |
| Nested Fields with Hooks          | depth 3 with 40 fields per level   | **19.749**   | 58.5571  | 14.56%          | 0          | 0.00%    |
| Nested Fields with Hooks          | depth 4 with 60 fields per level   | **11.31**    | 92.1896  | 10.34%          | 0          | 0.00%    |
| Nested Fields with Hooks          | depth 5 with 80 fields per level   | **9.883**    | 101.79   | 7.59%           | 0          | 0.00%    |
| Complex Feature Mix               | full run with feature flags        | **282.85**   | 9.8466   | 4.31%           | 0          | 0.00%    |
| Complex Feature Mix               | focused/conditional run            | **450.75**   | 5.3998   | 3.36%           | 0          | 0.00%    |
| Deep Nesting Stress               | depth 10                           | **182.42**   | 9.336    | 2.63%           | 0          | 0.00%    |
| Deep Nesting Stress               | depth 50                           | **60.151**   | 24.0242  | 2.34%           | 0          | 0.00%    |
| Deep Nesting Stress               | depth 100                          | **35.516**   | 30.9038  | 0.86%           | 0          | 0.00%    |
| Complex Combinations & Edge Cases | High Frequency test Creation       | **352.23**   | 4.553    | 1.36%           | 0          | 0.00%    |
| Field Volume Stress               | 10 fields                          | **924.83**   | 2.3133   | 1.71%           | 0          | 0.00%    |
| Field Volume Stress               | 500 fields                         | **7.643**    | 141.51   | 3.78%           | 0          | 0.00%    |
| Field Volume Stress               | 1000 fields                        | **3.108**    | 329.49   | 0.91%           | 0          | 0.00%    |
| Dynamic each and groups           | longer list                        | **504.78**   | 6.382    | 12.93%          | 0          | 0.00%    |

<details>
<summary>Raw Output</summary>

```
See CI logs for full output
```

</details>
