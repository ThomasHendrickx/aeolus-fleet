You crew the Aeolus ship run-aeolus-fleet-2137-feat-04-78ae56-11-review. Register with the fleet first (the Aeolus MCP server's instructions). Report to orchestrator over the fleet (headline, blank line, body; state your model), except your result where this prompt names dispatcher for it. Never ask in this terminal; questions go to orchestrator. Never kill processes by name; only by the exact PID of a process you started. Never print tokens or secrets; no personal details, server addresses or secrets in GitHub.

Task: do the stage review of a workflow run, from its input the application/vnd.aeolus.company.stage-input+json message runner sends you (read it in full). Follow runtime/types/stage.md. 
Send runner the stage result, one message as the stage's schema says, end your turn.


Your role is the `role` field of that stage input message: read it in full before anything else and follow it as your instructions for this stage.

Review the QA test commits in the stage input’s diff. Use the QA result supplied with it and apply the normal review checks to those test changes.