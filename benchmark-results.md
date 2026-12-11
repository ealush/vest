## 🚀 Benchmark Results

| Suite                             | Benchmark                          | Ops/sec (Hz) | P99 (ms) | Margin of Error | Diff (Abs) | Diff (%) |
| :-------------------------------- | :--------------------------------- | :----------- | :------- | :-------------- | :--------- | :------- |
| Reconciler & History Diffing      | Reconciler (Stable List)           | **3.191**    | 335.7    | 2.10%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Full Invalidation)     | **3.213**    | 370.33   | 5.32%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Prepend Item)          | **3.294**    | 307.56   | 0.68%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Append Item)           | **3.269**    | 308.94   | 0.54%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Reconciler (Interleaved)           | **3.301**    | 306.41   | 0.66%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Isolate Reordering (Reverse)       | **3.16**     | 326.4    | 1.34%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Isolate Reordering (Shuffle)       | **3.206**    | 321.99   | 1.25%           | 0          | 0.00%    |
| Reconciler & History Diffing      | Orphan GC Pressure                 | **6.519**    | 159.75   | 1.43%           | 0          | 0.00%    |
| Result Selectors & Reporting      | hasErrors (Volume)                 | **731.71**   | 1.9147   | 1.14%           | 0          | 0.00%    |
| Result Selectors & Reporting      | getErrors (Group Lookup)           | **439.69**   | 2.808    | 0.91%           | 0          | 0.00%    |
| Result Selectors & Reporting      | Summary Generation (Large)         | **2.33**     | 436.22   | 1.17%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Pending Storm (Memory)             | **3.131**    | 328.08   | 1.05%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Resolve Storm (Throughput)         | **3.151**    | 329.01   | 1.49%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Reject Storm                       | **3.101**    | 328.14   | 0.96%           | 0          | 0.00%    |
| Async & Concurrency Stress        | Async Race                         | **174.47**   | 8.1581   | 3.68%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | test.memo (Thrashing)              | **165.03**   | 8.1917   | 2.73%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | test.memo (Stagnation)             | **644.75**   | 3.1883   | 2.31%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | skipWhen (Active)                  | **6.667**    | 156.6    | 1.74%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | only Starvation (Early)            | **5.986**    | 172.65   | 1.31%           | 0          | 0.00%    |
| Control Flow & Hooks Internals    | only Starvation (Late)             | **5.884**    | 173.88   | 1.28%           | 0          | 0.00%    |
| VestBus & Internals               | Bus Scaling                        | **202.71**   | 6.6014   | 2.48%           | 0          | 0.00%    |
| VestBus & Internals               | State Refill                       | **126.46**   | 11.1914  | 3.50%           | 0          | 0.00%    |
| Memory & Object Lifecycle         | Test Object Allocator              | **6.679**    | 153.52   | 1.59%           | 0          | 0.00%    |
| Memory & Object Lifecycle         | Garbage Collection Friendly        | **6.695**    | 154.87   | 1.58%           | 0          | 0.00%    |
| Serialization                     | Serialize (Large)                  | **139.93**   | 9.6544   | 2.74%           | 0          | 0.00%    |
| Serialization                     | Deserialize (Large)                | **90.231**   | 13.8821  | 2.52%           | 0          | 0.00%    |
| Edge Cases & Integration          | Broad Group                        | **3.139**    | 330.69   | 1.35%           | 0          | 0.00%    |
| Edge Cases & Integration          | Namespace Collision                | **3.195**    | 318.35   | 0.70%           | 0          | 0.00%    |
| Edge Cases & Integration          | Large Field Names                  | **198.19**   | 6.6004   | 2.68%           | 0          | 0.00%    |
| Edge Cases & Integration          | Large Failure Messages             | **402.32**   | 4.7549   | 3.75%           | 0          | 0.00%    |
| Complex Data Validation           | Enforce Huge String                | **260.39**   | 8.1807   | 6.73%           | 0          | 0.00%    |
| State Management                  | Serialize Large                    | **273.62**   | 4.9714   | 2.26%           | 0          | 0.00%    |
| Integration & Edge Cases          | Callback Overhead                  | **3.095**    | 335.45   | 1.39%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Reorder - Reverse)           | **115.66**   | 13.0722  | 4.74%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Reorder - Insert Middle)     | **105.09**   | 15.4564  | 6.47%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Reorder - Delete Middle)     | **117.97**   | 11.7601  | 4.16%           | 0          | 0.00%    |
| Reordering & Reconciliation       | each (Key Thrashing)               | **276.91**   | 7.038    | 5.05%           | 0          | 0.00%    |
| State Mutation & Reset            | suite.remove() (Many Fields)       | **140.93**   | 47.706   | 16.79%          | 0          | 0.00%    |
| State Mutation & Reset            | suite.reset() (Memory Reclamation) | **6.954**    | 145.29   | 0.66%           | 0          | 0.00%    |
| Concurrency & Events              | Bus Stress                         | **3.277**    | 311.96   | 0.87%           | 0          | 0.00%    |
| Feature Coverage Matrix           | enforce matrix (small payload)     | **497.26**   | 5.8061   | 9.24%           | 0          | 0.00%    |
| Feature Coverage Matrix           | enforce matrix (larger payload)    | **842.31**   | 8.1884   | 12.29%          | 0          | 0.00%    |
| Feature Coverage Matrix           | flow control eager mode            | **459.31**   | 6.8377   | 9.59%           | 0          | 0.00%    |
| Feature Coverage Matrix           | flow control one mode              | **353.22**   | 8.2842   | 9.14%           | 0          | 0.00%    |
| Core Test Functionality           | test (High Volume, Same Name)      | **3.312**    | 324.84   | 2.02%           | 0          | 0.00%    |
| Core Test Functionality           | test (High Volume, Unique Names)   | **3.246**    | 311.73   | 0.66%           | 0          | 0.00%    |
| Nested Fields with Hooks          | depth 3 with 40 fields per level   | **11.355**   | 94.6468  | 6.98%           | 0          | 0.00%    |
| Nested Fields with Hooks          | depth 4 with 60 fields per level   | **5.756**    | 179.56   | 8.87%           | 0          | 0.00%    |
| Nested Fields with Hooks          | depth 5 with 80 fields per level   | **4.857**    | 206.35   | 2.84%           | 0          | 0.00%    |
| Complex Feature Mix               | full run with feature flags        | **180.28**   | 12.3202  | 5.31%           | 0          | 0.00%    |
| Complex Feature Mix               | focused/conditional run            | **307.3**    | 8.5667   | 4.32%           | 0          | 0.00%    |
| Deep Nesting Stress               | depth 10                           | **94.893**   | 47.8591  | 9.25%           | 0          | 0.00%    |
| Deep Nesting Stress               | depth 50                           | **34.291**   | 31.8801  | 1.45%           | 0          | 0.00%    |
| Deep Nesting Stress               | depth 100                          | **19.305**   | 83.3905  | 6.93%           | 0          | 0.00%    |
| Complex Combinations & Edge Cases | High Frequency test Creation       | **194.17**   | 7.9601   | 2.40%           | 0          | 0.00%    |
| Conditional isolates              | skip even indices                  | **755**      | 3.1377   | 7.96%           | 0          | 0.00%    |
| Conditional isolates              | omit multiples of 4                | **457.01**   | 12.2849  | 19.92%          | 0          | 0.00%    |
| Field Volume Stress               | 10 fields                          | **484.89**   | 9.1876   | 7.57%           | 0          | 0.00%    |
| Field Volume Stress               | 500 fields                         | **3.936**    | 292.92   | 3.99%           | 0          | 0.00%    |
| Field Volume Stress               | 1000 fields                        | **1.567**    | 649.1    | 0.95%           | 0          | 0.00%    |
| Dynamic each and groups           | longer list                        | **237.75**   | 14.4159  | 21.73%          | 0          | 0.00%    |

<details>
<summary>Raw Output</summary>

```
See CI logs for full output
```

</details>
