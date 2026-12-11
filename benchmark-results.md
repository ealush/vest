## 🚀 Benchmark Results

| Suite                             | Benchmark                          | Ops/sec (Hz) | P99 (ms) | Margin of Error | Diff (Abs) | Diff (%) |
| :-------------------------------- | :--------------------------------- | :----------- | :------- | :-------------- | :--------- | :------- |
| Reconciler & History Diffing      | Reconciler (Stable List)           | **7.389**    | 154.82   | 3.98%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Full Invalidation)     | **7.246**    | 194.88   | 10.40%          | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Prepend Item)          | **7.522**    | 148.14   | 3.08%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Append Item)           | **7.281**    | 168.87   | 7.48%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Interleaved)           | **7.586**    | 144.11   | 2.49%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Isolate Reordering (Reverse)       | **7.613**    | 132.69   | 0.48%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Isolate Reordering (Shuffle)       | **7.639**    | 132.67   | 0.89%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Orphan GC Pressure                 | **15.238**   | 76.857   | 4.38%           | 0          | 0.00%    |
| Result Selectors & Reporting      | getErrors (Group Lookup)           | **815.81**   | 3.3847   | 4.51%           | 0          | 0.00%    |
| Result Selectors & Reporting      | Summary Generation (Large)         | **5.48**     | 197.05   | 2.52%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Pending Storm (Memory)             | **7.512**    | 138.49   | 1.60%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Resolve Storm (Throughput)         | **7.072**    | 176.41   | 9.44%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Reject Storm                       | **7.388**    | 143.43   | 1.71%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Async Race                         | **300.64**   | 7.0845   | 6.40%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | test.memo (Thrashing)              | **303.2**    | 4.6535   | 6.75%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | skipWhen (Active)                  | **14.351**   | 84.3836  | 5.40%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | only Starvation (Early)            | **12.388**   | 86.682   | 2.15%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | only Starvation (Late)             | **12.881**   | 79.4535  | 0.86%           | 0          | 0.00%    |
| VestBus & Internals               | Bus Scaling                        | **374.37**   | 3.8435   | 2.55%           | 0          | 0.00%    |
| VestBus & Internals               | State Refill                       | **222.51**   | 7.1534   | 3.66%           | 0          | 0.00%    |
| Memory & Object Lifecycle         | Test Object Allocator              | **15.405**   | 71.4777  | 2.82%           | 0          | 0.00%    |
| Memory & Object Lifecycle         | Garbage Collection Friendly        | **15.665**   | 65.9203  | 1.03%           | 0          | 0.00%    |
| Serialization                     | Serialize (Large)                  | **231.97**   | 5.1811   | 0.95%           | 0          | 0.00%    |
| Serialization                     | Deserialize (Large)                | **93.314**   | 106.33   | 40.02%          | 0          | 0.00%    |
| Edge Cases & Integration          | Broad Group                        | **7.674**    | 136.18   | 1.33%           | 0          | 0.00%    |
| Edge Cases & Integration          | Namespace Collision                | **7.7**      | 135.35   | 1.47%           | 0          | 0.00%    |
| Edge Cases & Integration          | Large Field Names                  | **373.92**   | 3.7471   | 2.53%           | 0          | 0.00%    |
| Edge Cases & Integration          | Large Failure Messages             | **676.86**   | 2.9672   | 2.66%           | 0          | 0.00%    |
| Complex Data Validation           | Enforce Huge String                | **250.85**   | 4.2587   | 31.42%          | 0          | 0.00%    |
| State Management                  | Serialize Large                    | **485.04**   | 3.1      | 1.79%           | 0          | 0.00%    |
| Integration & Edge Cases          | Callback Overhead                  | **6.43**     | 188.42   | 7.70%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Reorder - Reverse)           | **216.69**   | 8.8783   | 5.58%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Reorder - Insert Middle)     | **210.97**   | 6.4838   | 3.29%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Reorder - Delete Middle)     | **213.11**   | 9.5263   | 4.82%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Key Thrashing)               | **491.04**   | 4.3072   | 4.61%           | 0          | 0.00%    |
| State Mutation & Reset            | suite.remove() (Many Fields)       | **251.78**   | 9.4405   | 20.20%          | 0          | 0.00%    |
| State Mutation & Reset            | suite.reset() (Memory Reclamation) | **16.66**    | 61.025   | 0.78%           | 0          | 0.00%    |
| Concurrency & Events              | Bus Stress                         | **7.483**    | 148.39   | 2.94%           | 0          | 0.00%    |
| Feature Coverage Matrix           | enforce matrix (small payload)     | **966.04**   | 4.4577   | 9.11%           | 0          | 0.00%    |
| Feature Coverage Matrix           | flow control eager mode            | **864.5**    | 4.8392   | 8.57%           | 0          | 0.00%    |
| Feature Coverage Matrix           | flow control one mode              | **637.65**   | 4.166    | 7.14%           | 0          | 0.00%    |
| Core Test Functionality           | test (High Volume, Same Name)      | **7.398**    | 138.6    | 1.02%           | 0          | 0.00%    |
| Core Test Functionality           | test (High Volume, Unique Names)   | **7.278**    | 139.47   | 0.67%           | 0          | 0.00%    |
| Nested Fields with Hooks          | depth 3 with 40 fields per level   | **22.116**   | 56.7555  | 21.63%          | 0          | 0.00%    |
| Nested Fields with Hooks          | depth 4 with 60 fields per level   | **12.68**    | 81.4888  | 7.89%           | 0          | 0.00%    |
| Nested Fields with Hooks          | depth 5 with 80 fields per level   | **11.46**    | 88.6259  | 19.88%          | 0          | 0.00%    |
| Complex Feature Mix               | full run with feature flags        | **321.38**   | 8.3993   | 4.60%           | 0          | 0.00%    |
| Complex Feature Mix               | focused/conditional run            | **510.76**   | 5.5632   | 3.75%           | 0          | 0.00%    |
| Deep Nesting Stress               | depth 10                           | **161.38**   | 13.1983  | 7.86%           | 0          | 0.00%    |
| Deep Nesting Stress               | depth 50                           | **61.916**   | 23.5253  | 2.09%           | 0          | 0.00%    |
| Deep Nesting Stress               | depth 100                          | **40.045**   | 26.6879  | 0.86%           | 0          | 0.00%    |
| Complex Combinations & Edge Cases | High Frequency test Creation       | **378.72**   | 4.2677   | 1.97%           | 0          | 0.00%    |
| Field Volume Stress               | 10 fields                          | **719.57**   | 7.6619   | 8.02%           | 0          | 0.00%    |
| Field Volume Stress               | 500 fields                         | **9.118**    | 114.72   | 1.25%           | 0          | 0.00%    |
| Field Volume Stress               | 1000 fields                        | **3.83**     | 271.34   | 1.22%           | 0          | 0.00%    |
| Dynamic each and groups           | longer list                        | **481.45**   | 8.4193   | 15.79%          | 0          | 0.00%    |

<details>
<summary>Raw Output</summary>

```
See CI logs for full output
```

</details>
