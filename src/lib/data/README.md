# Data-access layer
The ONLY place that may import `@/db`. Every function takes a `Session`
(employeeId, role) and applies role + reporting-relationship scoping.
Select only the columns each view needs. Deny by default.
