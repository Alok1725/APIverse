#!/usr/bin/env node
/**
 * Run monitor jobs once and exit. Used by the GitHub Actions schedule.
 *
 *   node monitor/cli.js health alerts
 *   node monitor/cli.js all          # sync, health, changelog, alerts
 */
import { runJob, JOBS } from './run.js'
import { db } from './lib/util.js'

let jobs = process.argv.slice(2).filter((a) => !a.startsWith('--')) // flags such as --force are read by the jobs
if (!jobs.length || jobs.includes('--help')) {
  console.log(`usage: node monitor/cli.js <job...>\njobs: ${Object.keys(JOBS).join(', ')}, all`)
  process.exit(jobs.length ? 0 : 1)
}
if (jobs.includes('all')) jobs = ['sync', 'health', 'changelog', 'alerts']

let failed = false
for (const job of jobs) {
  try {
    await runJob(job)
  } catch (err) {
    console.error(`[monitor:${job}]`, err.message)
    failed = true
  }
}
await db.$disconnect()
process.exit(failed ? 1 : 0)
