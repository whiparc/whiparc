// Default parameters for a node dropped on the canvas, kept apart from the
// workspace page so the generators and tests can share them. A Next.js page
// module may not export anything but the page, so these cannot live there.

/**
 * The subnet ID that canvases used to be created with. It names no real subnet,
 * so any deploy that used it failed (InvalidSubnetID.NotFound on LocalStack).
 * It is no longer a default, but canvases saved before the change still carry
 * it, so the generators treat it as "not set". The Go compiler keeps the same
 * constant in apps/api/importer/compiler.go.
 */
export const PLACEHOLDER_SUBNET_ID = 'subnet-0123456789abcdef0';

/** The bucket name the generators fall back to when a node has none. */
export const DEFAULT_BUCKET_NAME = 'whiparc-user-bucket';

/** True for an empty subnet ID and for the retired placeholder. */
export function isUnsetSubnetId(value: unknown): boolean {
  return typeof value !== 'string' || value.trim() === '' || value.trim() === PLACEHOLDER_SUBNET_ID;
}

/**
 * A bucket name for a newly created S3 node: the default plus a random suffix,
 * for example whiparc-user-bucket-3f9a1c2e. Bucket names are global, so the
 * fixed default fails with BucketAlreadyExists as soon as a second project (or
 * another account) deploys it. The suffix is 8 lowercase hex digits, which
 * keeps the name inside the S3 rules (3 to 63 characters, lowercase).
 * apps/api/aigen applies the same shape to nodes proposed by AI mode.
 */
export function newBucketName(random: () => number = Math.random): string {
  let suffix = '';
  while (suffix.length < 8) suffix += Math.floor(random() * 16).toString(16);
  return `${DEFAULT_BUCKET_NAME}-${suffix}`;
}

/**
 * Parameters of a node that has none saved. Stable between calls, so it is safe
 * to render. The bucket name is the fallback the generators use for a saved
 * node without a name, not a name for a new bucket: use
 * createDefaultParametersForNode for that.
 */
export function getDefaultParametersForNode(nodeId: string): Record<string, unknown> {
  if (nodeId.startsWith('aws_instance.web_server')) {
    return {
      instanceName: 'web_server',
      amiId: 'ami-785db401',
      instanceType: 't3.medium',
      subnetId: '',
      securityGroupId: '',
      rootVolumeSize: 50,
      tags: [
        { key: 'Environment', value: 'prod' },
        { key: 'Role', value: 'web' }
      ]
    };
  }
  if (nodeId.startsWith('aws_security_group')) {
    return {
      sgName: 'web_sg',
      vpcId: '',
      description: 'Allows HTTP/HTTPS inbound & SSH access',
      ingressPorts: '80, 443, 22'
    };
  }
  if (nodeId.startsWith('aws_s3_bucket')) {
    return {
      bucketName: DEFAULT_BUCKET_NAME,
      forceDestroy: true,
      versioningEnabled: true,
      blockPublicAccess: true,
      encryptionEnabled: true
    };
  }
  if (nodeId.startsWith('aws_db_instance')) {
    return {
      dbName: 'appdb',
      allocatedStorage: 20,
      instanceClass: 'db.t3.micro',
      username: 'dbadmin',
      password: 'SuperSecurePassword123!',
      engineVersion: '14.1',
      vpcSecurityGroupIds: '',
      dbSubnetGroupName: '',
      publiclyAccessible: false,
      storageEncrypted: true,
      multiAz: false
    };
  }
  if (nodeId.startsWith('aws_vpc')) {
    return {
      vpcName: 'app_vpc',
      cidrBlock: '10.0.0.0/16',
      enableDnsHostnames: true
    };
  }
  if (nodeId.startsWith('aws_subnet')) {
    return {
      subnetName: 'app_subnet_1a',
      vpcId: 'aws_vpc.app_vpc.id',
      cidrBlock: '10.0.1.0/24',
      availabilityZone: 'us-east-1a',
      mapPublicIp: true
    };
  }
  // Ansible Nodes
  if (nodeId.startsWith('apt_install')) {
    return {
      packages: 'curl, git, jq',
      state: 'present',
      ansibleHost: '',
      ansibleUser: 'ubuntu'
    };
  }
  if (nodeId.startsWith('create_user')) {
    return {
      username: 'deployer',
      shell: '/bin/bash',
      createHome: true,
      ansibleHost: '',
      ansibleUser: 'ubuntu'
    };
  }
  if (nodeId.startsWith('systemd_service')) {
    return {
      serviceName: 'nginx',
      state: 'started',
      enabled: true,
      ansibleHost: '',
      ansibleUser: 'ubuntu'
    };
  }
  if (nodeId.startsWith('git_clone')) {
    return {
      repoUrl: 'https://github.com/whiparc/sample-app.git',
      destPath: '/var/www/app',
      branch: 'main',
      ansibleHost: '',
      ansibleUser: 'ubuntu'
    };
  }
  if (nodeId.startsWith('shell_command')) {
    return {
      command: 'echo "hello infrastructure"',
      chdir: '/tmp',
      ansibleHost: '',
      ansibleUser: 'ubuntu'
    };
  }
  if (nodeId.startsWith('file_copy')) {
    return {
      srcPath: 'config.json',
      destPath: '/var/www/app/config.json',
      owner: 'www-data',
      mode: '0644',
      ansibleHost: '',
      ansibleUser: 'ubuntu'
    };
  }
  if (nodeId.startsWith('open-port')) {
    return {
      port: '80',
      ansibleHost: '',
      ansibleUser: 'ubuntu'
    };
  }
  if (nodeId.startsWith('postgresql')) {
    return {
      dbUser: 'postgres',
      dbPass: 'postgres',
      ansibleHost: '',
      ansibleUser: 'ubuntu'
    };
  }
  if (nodeId.startsWith('deploy-node-app')) {
    return {
      startCommand: 'npm start',
      appPort: '3000',
      ansibleHost: '',
      ansibleUser: 'ubuntu'
    };
  }
  if (nodeId.startsWith('update-packages')) {
    return {
      ansibleHost: '',
      ansibleUser: 'ubuntu'
    };
  }
  if (nodeId.startsWith('nginx')) {
    return {
      ansibleHost: '',
      ansibleUser: 'ubuntu'
    };
  }
  if (nodeId.startsWith('nodejs')) {
    return {
      ansibleHost: '',
      ansibleUser: 'ubuntu'
    };
  }
  if (nodeId.startsWith('copy-env')) {
    return {
      ansibleHost: '',
      ansibleUser: 'ubuntu'
    };
  }
  // Kubernetes Nodes
  if (nodeId.startsWith('k8s_deployment')) {
    return {
      deploymentName: 'app-deploy',
      replicas: 3,
      imageName: 'nginx:1.21',
      containerPort: 80,
      cpuLimit: '500m',
      memoryLimit: '512Mi'
    };
  }
  if (nodeId.startsWith('k8s_service')) {
    return {
      serviceName: 'app-service',
      serviceType: 'ClusterIP',
      port: 80,
      targetPort: 80
    };
  }
  if (nodeId.startsWith('k8s_configmap')) {
    return {
      configMapName: 'app-config',
      dataKey: 'APP_ENV',
      dataValue: 'production'
    };
  }
  if (nodeId.startsWith('k8s_secret')) {
    return {
      secretName: 'app-secret',
      secretKey: 'DB_PASSWORD',
      secretValue: 'SecretString123'
    };
  }
  if (nodeId.startsWith('k8s_ingress')) {
    return {
      ingressName: 'app-ingress',
      host: 'app.local',
      path: '/',
      serviceName: 'app-service',
      servicePort: 80
    };
  }
  if (nodeId.startsWith('k8s_pvc')) {
    return {
      pvcName: 'app-pvc',
      storageSize: '10Gi',
      storageClass: 'standard'
    };
  }
  return {};
}

/**
 * Parameters for a node being created now. Same as getDefaultParametersForNode,
 * except that an S3 bucket gets its own random name. Existing nodes keep the
 * name stored in their parameters, so Terraform never sees a rename.
 */
export function createDefaultParametersForNode(nodeId: string, random?: () => number): Record<string, unknown> {
  const params = getDefaultParametersForNode(nodeId);
  if (nodeId.startsWith('aws_s3_bucket')) {
    params.bucketName = newBucketName(random);
  }
  return params;
}
