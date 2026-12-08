# Security

Please report vulnerabilities to **qloakai@qloak-ai.xyz**. Do not open a public issue for a vulnerability.

Status: **beta, not audited.**

pq-claims-lint reads text files and prints a report. It doesn't run the files it reads, open network connections or
follow links. The only process it starts is `git ls-files` in the directories you give it (skip that with `--no-git`).

Custom rules in a config file are JavaScript regular expressions; a hostile config can make a run slow, so review
configs from other people like code.
