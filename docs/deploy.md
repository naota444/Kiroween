# Deploying and operating Doodle Nearby

This page is for the project owner. It explains how the app is deployed to AWS, how to check that it works, what to look at when it stops, and how to remove it after the contest.

All resources are created in the project's selected Region. This page does not name a Region or an account ID; use the ones shown in AWS Settings and in your AWS CLI profile.

## Architecture

```mermaid
flowchart LR
  Browser["Browser (phone / PC)"] -->|"HTTPS /"| CF["CloudFront"]
  Browser -->|"WSS /ws"| CF
  CF -->|"static files"| S3["S3 bucket (private)"]
  CF -->|"/ws"| APIGW["API Gateway WebSocket API (stage ws)"]
  APIGW --> Lambda["Lambda (WsHandler)"]
  Lambda --> DDB[("DynamoDB table (TTL)")]
  Lambda -->|"Converse API"| Bedrock["Amazon Bedrock"]
  Lambda -->|"post to connection"| APIGW
```

Three CDK stacks hold the app. References go in one direction only: Web, then Api, then Data.

| Stack                   | Contents                                                             |
| ----------------------- | -------------------------------------------------------------------- |
| `DoodleNearbyDataStack` | DynamoDB table (on-demand, TTL, termination and deletion protection) |
| `DoodleNearbyApiStack`  | WebSocket API (stage `ws`), Lambda handler, IAM permissions          |
| `DoodleNearbyWebStack`  | S3 bucket, CloudFront distribution, the `/ws` route to the API       |

`GithubOidcStack` is separate. It lets GitHub Actions deploy without access keys.

## First-time setup

Run these steps once, with your own AWS credentials, in the selected Region.

1. **Check the CDK bootstrap.** The bootstrap stack `CDKToolkit` must exist:
   `aws cloudformation describe-stacks --stack-name CDKToolkit`.
   If it does not, run `npx cdk bootstrap` from the `infra` directory.
2. **Deploy `GithubOidcStack` first.** From the `infra` directory: `npx cdk deploy GithubOidcStack`.
   If the account already has a GitHub OIDC provider, pass its ARN:
   `npx cdk deploy GithubOidcStack -c githubOidcProviderArn=<provider-arn>`.
   Copy the stack output `GithubActionsRoleArn`.
3. **Set the GitHub repository variables** (Settings > Secrets and variables > Actions > Variables):
   - `AWS_ROLE_ARN`: the `GithubActionsRoleArn` output from step 2.
   - `AWS_REGION`: the selected Region.
   - `DEPLOY_ENABLED`: leave unset (or `false`) until step 5.
4. **Deploy the app by hand the first time.** From the `infra` directory: `npx cdk deploy 'DoodleNearby*'`.
   CloudFront can take up to about 15 minutes to create. A manual first deploy makes a failure easy to read: look at the first `_FAILED` event.
   Then publish the web app, as the CD workflow does:
   ```bash
   npx tsc -b packages/core && npm run build -w apps/web
   aws s3 sync apps/web/dist s3://<WebBucketName> --delete
   aws cloudfront create-invalidation --distribution-id <WebDistributionId> --paths '/*'
   ```
   `WebBucketName`, `WebDistributionId` and `PublicUrl` are outputs of `DoodleNearbyWebStack`.
5. **Turn on CD.** Set the repository variable `DEPLOY_ENABLED` to `true`. After that, every push to `main` runs `.github/workflows/cd.yml`, which deploys the stacks, builds the web app, syncs it to S3 and invalidates CloudFront.

## Smoke test

The smoke test opens two WebSocket clients through the public URL, creates a room, joins it by code, sends a drawing, checks that both clients receive it, and leaves. It is not run in CI.

```bash
npm run smoke -- https://<public-url-host>
```

It prints `Smoke test passed.` and exits with 0 on success. On failure it prints the failed step and exits with 1. Each step times out after 10 seconds.

## Limits that users can notice

- **Idle timeout: 10 minutes.** API Gateway closes a WebSocket connection that sends no message for 10 minutes. The user may need to reload the page to reconnect.
- **Maximum connection time: 2 hours.** API Gateway closes any WebSocket connection after 2 hours.
- **Request rate.** The stage allows 20 requests per second, with a burst of 40. Requests above that are rejected.
- **Data lifetime.** A room and its drawings are deleted as soon as the last person leaves (or loses the connection), and at the latest about 3 hours after the room is created. The DynamoDB TTL stays as the fallback for anything that was not deleted when the last person left.

## When the app stops responding

Check these in order.

1. **Spend limit.** If a spend limit is set and exceeded, the project is paused and calls fail with access-denied errors. Open AWS Settings > Billing. Only a project owner can change the limit.
2. **Plan and supported services.** `aws freetier get-account-plan-state` shows whether the project is on the free or the paid plan. Check that each service used here is available on that plan.
3. **Lambda concurrency.** `aws lambda get-account-settings` shows the account's concurrent-execution limit and current use. Throttled invocations show up in the Lambda metrics in CloudWatch.
4. **Lambda logs.** Look at the log group of the handler (`/aws/lambda/...`) for errors. The logs contain no room codes, locations or image data.
5. **Stack state.** `aws cloudformation describe-stacks --stack-name DoodleNearbyApiStack` (and the other two). A stack in a `_FAILED` or `ROLLBACK` state needs its first failed event read before any retry.
6. **CD failures.** When the CD workflow fails, read its job summary on the GitHub Actions run page.

## The AI roles

No bot joins rooms: everyone in a room is a person. The Lambda function asks Amazon Bedrock (the model `amazon.nova-lite-v1:0`) in two roles, both inside the games. The app has no AI host: the AI never comments on drawings.

| Role      | When                                  | Limits                                                                     |
| --------- | ------------------------------------- | -------------------------------------------------------------------------- |
| AI judge  | A vote in "Theme contest" ties        | Once per tie, 8-second timeout                                             |
| AI reader | After each drawing in "Picture chain" | Once per drawing, 8-second timeout, inside the Lambda that got the drawing |

Both roles share the same daily limit: at most `AI_DAILY_CAP` calls per UTC day over all rooms. A failed or late call is not retried: the drawing is delivered anyway, and the game goes on (the tie stands, or the drawing counts as fitting the chain). The Lambda timeout is 15 seconds, which the 8-second reader call and the other work in one invocation fit in.

Three environment variables of the function control this. Their values come from `infra/lib/constants.ts`.

| Variable       | Value now               | Meaning                                                                    |
| -------------- | ----------------------- | -------------------------------------------------------------------------- |
| `AI_MODE`      | `bedrock`               | `bedrock` calls Bedrock. Anything else (or unset) uses fixed mock answers. |
| `AI_MODEL_ID`  | `amazon.nova-lite-v1:0` | The model. The role may use this one model only.                           |
| `AI_DAILY_CAP` | `2000`                  | Most Bedrock calls per UTC day, for all rooms together (0 to 100,000).     |

### Turn the AI off at once

Set `AI_MODE` to `mock` on the function. No code change or deploy is needed. The games keep working with fixed mock answers; only the calls to Bedrock stop.

`aws lambda update-function-configuration` replaces the whole environment, so read the current values first and send all of them back:

```bash
aws lambda get-function-configuration --function-name <function-name> --query Environment.Variables
aws lambda update-function-configuration --function-name <function-name> \
  --environment 'Variables={TABLE_NAME=<table-name>,AI_MODE=mock,AI_MODEL_ID=amazon.nova-lite-v1:0,AI_DAILY_CAP=2000}'
```

`<function-name>` is the function of `DoodleNearbyApiStack` (see the stack resources in the CloudFormation console). `<table-name>` is the `TableName` output of `DoodleNearbyDataStack`, which is the value the function already has.

The next `cdk deploy` (including the CD workflow) puts the values of `constants.ts` back, so `AI_MODE` becomes `bedrock` again. To keep it off for good, change `AI_MODE` in `infra/lib/constants.ts` to `'mock'` and deploy.

### Change the daily limit

Set `AI_DAILY_CAP` in the same way, or change `AI_DAILY_CAP` in `infra/lib/constants.ts` and deploy. It must be a whole number from 0 to 100,000; any other value is replaced by 2000. With 0, Bedrock is never called, and the games still work. The count starts again at 00:00 UTC. A call that fails still counts.

### Change the model

Change `AI_MODEL_ID` in `infra/lib/constants.ts` and deploy, so that the environment variable and the permission change together. The role is allowed to use only the model in that constant. If you change only the environment variable of the function, Bedrock answers `AccessDeniedException`; the call fails safely (nothing breaks), but the AI roles do not work. The model must also be available in the selected Region.

### Cost and the spend limit

Bedrock costs at most the daily limit times the cost of one call. One call costs roughly 0.0001 US dollars, so the default 2000 calls per day are about 0.2 US dollars per day at most. If the project's spend limit is exceeded, the whole project stops, not only the AI; see "When the app stops responding".

## Removing the app after the contest

Do not delete anything automatically. **Ask the project owner first**, and decide whether to keep or delete each resource. The public URL must stay up until the contest's judging ends.

The data table is protected in three ways, and each one must be turned off on purpose:

| Protection                                              | Where it is set                                                      |
| ------------------------------------------------------- | -------------------------------------------------------------------- |
| Stack termination protection on `DoodleNearbyDataStack` | `terminationProtection: true` in `infra/lib/data-stack.ts`           |
| Table deletion protection (`deletionProtection`)        | `deletionProtection: true` on the table in `infra/lib/data-stack.ts` |
| Retain on delete (`RemovalPolicy.RETAIN`)               | `removalPolicy: RemovalPolicy.RETAIN` on the table                   |

Steps, after the owner agrees:

1. **Turn CD off** so that a push does not redeploy: set `DEPLOY_ENABLED` to `false`.
2. **Remove the table protections in the code.** In `infra/lib/data-stack.ts`, set `terminationProtection` to `false`, `deletionProtection` to `false`, and `removalPolicy` to `RemovalPolicy.DESTROY`. Deploy the change first: `npx cdk deploy DoodleNearbyDataStack`. CloudFormation must apply `deletionProtection: false` to the table before the table can be deleted.
3. **Delete the stacks in reverse order**, one at a time, so that no stack is deleted while another one still uses it:
   ```bash
   npx cdk destroy DoodleNearbyWebStack
   npx cdk destroy DoodleNearbyApiStack
   npx cdk destroy DoodleNearbyDataStack
   ```
   The web bucket is emptied automatically when `DoodleNearbyWebStack` is deleted.
4. **If you only want to keep the stacks but remove the data**, leave the code as it is and delete the table by hand after turning off its deletion protection:
   `aws dynamodb update-table --table-name <TableName> --no-deletion-protection-enabled`, then `aws dynamodb delete-table --table-name <TableName>`. `TableName` is an output of `DoodleNearbyDataStack`.
5. **Optionally delete `GithubOidcStack`** with `npx cdk destroy GithubOidcStack`, and remove the repository variables `AWS_ROLE_ARN`, `AWS_REGION` and `DEPLOY_ENABLED`.
6. Check in the AWS console that no `DoodleNearby*` stack, no table and no `doodle-nearby-web-*` bucket remain.
