import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Match } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { API_STACK_NAME, DATA_STACK_NAME, WEB_BUCKET_PREFIX, WEB_STACK_NAME } from './constants.js';
import { findRepoRoot } from './repo-root.js';
import {
  REGION_NAME_PATTERN,
  buildTestStacks,
  hasWildcardActionAndResource,
  policyStatements,
} from './test-app.js';

// CloudFront のマネージドポリシー ID
const ALL_VIEWER_EXCEPT_HOST_HEADER = 'b689b0a8-53d0-40ab-baf2-68738e2966ac';
const CACHING_DISABLED = '4135ea2d-6df8-44a3-9df3-4b5a84be39ad';

type DistributionConfig = {
  CacheBehaviors: Array<Record<string, unknown>>;
  DefaultCacheBehavior: Record<string, unknown>;
  Origins: Array<Record<string, unknown>>;
};

describe('DoodleNearbyWebStack', () => {
  const { data, api, web, templates } = buildTestStacks();
  const template = templates.web;

  it('バケットはパブリックアクセスをすべて遮断し、名前は doodle-nearby-web- で始まる', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
      BucketName: {
        'Fn::Join': ['', [WEB_BUCKET_PREFIX, Match.anyValue(), '-', Match.anyValue()]],
      },
    });
  });

  it('配信は OAC を使い、既定 behavior は HTTPS にリダイレクトする', () => {
    template.resourceCountIs('AWS::CloudFront::OriginAccessControl', 1);
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: {
        DefaultRootObject: 'index.html',
        DefaultCacheBehavior: { ViewerProtocolPolicy: 'redirect-to-https', Compress: true },
      },
    });
  });

  it('/ws の behavior は、キャッシュ無効で、Host を転送しない', () => {
    const dist = Object.values(template.findResources('AWS::CloudFront::Distribution'))[0] as {
      Properties: { DistributionConfig: DistributionConfig };
    };
    const ws = dist.Properties.DistributionConfig.CacheBehaviors.find(
      (b) => b['PathPattern'] === '/ws',
    );
    expect(ws).toBeDefined();
    expect(ws?.['OriginRequestPolicyId']).toBe(ALL_VIEWER_EXCEPT_HOST_HEADER);
    expect(ws?.['CachePolicyId']).toBe(CACHING_DISABLED);
    expect(ws?.['AllowedMethods']).toEqual(['GET', 'HEAD']);
    expect(ws?.['ViewerProtocolPolicy']).toBe('https-only');
    // Host を転送するポリシー(AllViewer)や、独自のオリジンリクエストポリシーを使っていない
    expect(template.findResources('AWS::CloudFront::OriginRequestPolicy')).toEqual({});
  });

  it('/ws のオリジンは execute-api で、HTTPS だけ', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: {
        Origins: Match.arrayWith([
          Match.objectLike({
            CustomOriginConfig: Match.objectLike({ OriginProtocolPolicy: 'https-only' }),
            DomainName: {
              'Fn::Join': [
                '.',
                [Match.anyValue(), 'execute-api', Match.anyValue(), Match.anyValue()],
              ],
            },
          }),
        ]),
      },
    });
  });

  it('セキュリティヘッダーのポリシーがある', () => {
    template.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
      ResponseHeadersPolicyConfig: Match.objectLike({
        SecurityHeadersConfig: Match.objectLike({
          StrictTransportSecurity: Match.objectLike({ AccessControlMaxAgeSec: 31536000 }),
          FrameOptions: Match.objectLike({ FrameOption: 'DENY' }),
          ReferrerPolicy: Match.objectLike({ ReferrerPolicy: 'no-referrer' }),
        }),
      }),
    });
  });

  it('必要な出力がそろい、cd.yml が読む名前と一致する', () => {
    const outputs = Object.keys(template.toJSON().Outputs as object);
    expect(outputs.sort()).toEqual(['PublicUrl', 'WebBucketName', 'WebDistributionId']);
    const cd = readFileSync(path.join(findRepoRoot(), '.github/workflows/cd.yml'), 'utf8');
    expect(cd).toContain(`--stack-name ${WEB_STACK_NAME}`);
    expect(cd).toContain("OutputKey=='WebBucketName'");
    expect(cd).toContain("OutputKey=='WebDistributionId'");
  });

  it('スタック名は cd.yml の DoodleNearby* に一致し、参照は Web -> Api -> Data の一方向だけ', () => {
    expect(web.dependencies).toEqual([api]);
    expect(api.dependencies).toEqual([data]);
    expect(data.dependencies).toEqual([]);
    for (const name of [DATA_STACK_NAME, API_STACK_NAME, WEB_STACK_NAME]) {
      expect(name.startsWith('DoodleNearby')).toBe(true);
    }
    expect(WEB_STACK_NAME).toBe('DoodleNearbyWebStack');
  });

  it('Lambda@Edge と Region の固定がなく、Action と Resource がどちらも * の許可がない', () => {
    const json = JSON.stringify(template.toJSON());
    expect(json).not.toContain('LambdaFunctionAssociations');
    expect(json).not.toMatch(REGION_NAME_PATTERN);
    expect(hasWildcardActionAndResource(policyStatements(template))).toBe(false);
  });
});
