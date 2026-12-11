import { describe, expect, it } from "vitest";
import { generateTerraformFiles } from "../bundleGenerator";
import {
  DEFAULT_BUCKET_NAME,
  PLACEHOLDER_SUBNET_ID,
  createDefaultParametersForNode,
  getDefaultParametersForNode,
  isUnsetSubnetId,
  newBucketName,
} from "../nodeDefaults";
import { awsTarget, ec2, node } from "./fixtures";

const S3_ID = "aws_s3_bucket";
// The bucket rules the catalog enforces for AI-proposed buckets
// (apps/api/catalog, patBucket and MaxLen).
const BUCKET_RULE = /^[a-z0-9][a-z0-9.-]{2,62}$/;

describe("EC2 default", () => {
  it("leaves the subnet empty, so the untouched node deploys", () => {
    expect(getDefaultParametersForNode("aws_instance.web_server").subnetId).toBe("");
    expect(createDefaultParametersForNode("aws_instance.web_server").subnetId).toBe("");
  });

  it("compiles a freshly dropped node without any subnet ID of its own", () => {
    const params = createDefaultParametersForNode("aws_instance.web_server");
    const { mainTf } = generateTerraformFiles([awsTarget("localstack", "us-east-1"), ec2(params)], []);
    expect(mainTf).toContain("subnet_id     = tolist(data.aws_subnets.default.ids)[0]");
    expect(mainTf).not.toMatch(/subnet-[0-9a-f]{8,}/);
  });

  it("recognises the retired placeholder, with or without padding, and nothing else", () => {
    expect(isUnsetSubnetId(PLACEHOLDER_SUBNET_ID)).toBe(true);
    expect(isUnsetSubnetId(` ${PLACEHOLDER_SUBNET_ID} `)).toBe(true);
    expect(isUnsetSubnetId("")).toBe(true);
    expect(isUnsetSubnetId(undefined)).toBe(true);
    expect(isUnsetSubnetId("subnet-0abc1234")).toBe(false);
    expect(isUnsetSubnetId("aws_subnet.app_subnet_1a.id")).toBe(false);
    expect(isUnsetSubnetId("var.subnet_id")).toBe(false);
  });
});

describe("S3 default", () => {
  it("gives every new bucket its own name, inside the S3 rules", () => {
    const names = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const name = createDefaultParametersForNode(S3_ID).bucketName as string;
      expect(name).toMatch(/^whiparc-user-bucket-[0-9a-f]{8}$/);
      expect(name).toMatch(BUCKET_RULE);
      names.add(name);
    }
    expect(names.size).toBeGreaterThan(45);
  });

  it("builds the suffix from the random source it is given", () => {
    expect(newBucketName(() => 0)).toBe("whiparc-user-bucket-00000000");
    expect(newBucketName(() => 0.999)).toBe("whiparc-user-bucket-ffffffff");
  });

  it("keeps the rest of the bucket defaults", () => {
    const { bucketName, ...rest } = createDefaultParametersForNode(S3_ID);
    expect(bucketName).toBeTruthy();
    expect(rest).toEqual({
      forceDestroy: true,
      versioningEnabled: true,
      blockPublicAccess: true,
      encryptionEnabled: true,
    });
  });

  // getDefaultParametersForNode is what the inspector shows for a node that has no
  // saved parameters, so it must not change between renders. It also has to equal
  // the name the generator falls back to for such a node.
  it("shows a stable name for a node without saved parameters, equal to the generator's fallback", () => {
    expect(getDefaultParametersForNode(S3_ID).bucketName).toBe(DEFAULT_BUCKET_NAME);
    expect(getDefaultParametersForNode(S3_ID)).toEqual(getDefaultParametersForNode(S3_ID));

    const bare = node("aws_s3_bucket_1", { tech: "Terraform", label: "Object Storage (S3)", parameters: {} });
    const { mainTf } = generateTerraformFiles([awsTarget("localstack", "us-east-1"), bare], []);
    expect(mainTf).toContain(`bucket        = "${DEFAULT_BUCKET_NAME}"`);
  });

  it("emits the stored name unchanged, so a deployed bucket is never renamed", () => {
    for (const stored of [DEFAULT_BUCKET_NAME, "whiparc-user-bucket-3f9a1c2e", "uploads"]) {
      const bucket = node("aws_s3_bucket_1", {
        tech: "Terraform",
        label: "Object Storage (S3)",
        parameters: { ...createDefaultParametersForNode(S3_ID), bucketName: stored },
      });
      const { mainTf } = generateTerraformFiles([awsTarget("localstack", "us-east-1"), bucket], []);
      expect(mainTf).toContain(`resource "aws_s3_bucket" "${stored}"`);
      expect(mainTf).toContain(`bucket        = "${stored}"`);
    }
  });

  it("gives two projects dropping the default two different buckets", () => {
    const tf = () => {
      const bucket = node("aws_s3_bucket_1", {
        tech: "Terraform",
        label: "Object Storage (S3)",
        parameters: createDefaultParametersForNode(S3_ID),
      });
      return generateTerraformFiles([awsTarget("localstack", "us-east-1"), bucket], []).mainTf;
    };
    const bucketLine = (s: string) => s.match(/bucket\s+= "(whiparc-user-bucket-[0-9a-f]{8})"/)?.[1];
    expect(bucketLine(tf())).toBeTruthy();
    expect(bucketLine(tf())).not.toBe(bucketLine(tf()));
  });
});
