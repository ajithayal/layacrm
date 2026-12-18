# Local verification measurements

The responsive sweeps include expected signed-out workspace responses. Each measurement is a page state at one viewport.

| Sweep | Checks | Layout findings | Expected HTTP 401 events |
|---|---:|---:|---:|
business | 903 | 0 | 1
tenant-after | 238 | 0 | 2

## Local HTTP timings

20 sequential requests per route on a warm loopback connection, after one warm-up. These timings exclude rendering, authentication, concurrent traffic and remote networks. They establish a baseline only.

| Route | Median ms | p95 ms |
|---|---:|---:|
/ | 6.7 | 7.7
/api/v1/entry | 6.5 | 7.9
/api/v1/status | 2.8 | 3.3

The running API exposed 92 documented paths. See [OpenAPI schema](api-v1.json).
