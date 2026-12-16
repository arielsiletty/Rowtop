import { describe, expect, it } from "vitest";
import {
  Account,
  Address,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import { getPublicConfig, type PublicConfig } from "@/lib/config";
import {
  RelayValidationError,
  parseRelayRequestBody,
  relayErrorMessageFor,
  validateRelayRequest,
  type RelayValidationCode,
} from "@/lib/relay/validate";

const config: PublicConfig = getPublicConfig({});
const USDC = config.usdcContractId;
const ROWTOP = config.rowtopContractId;
const WALLET_FROM = "CBIJTFBQEE62QKJURFJP25ORBQFSW44HUJ4IALWLPNX4WH57X6GR7OK5";
const WALLET_TO = "CC5PTD3H4GHD4A4UEVKGCIFAXQMP2E4Z47YW4CRGTISZYQSJUB54UJQ4";
const IDEM = "idempotency-key-0001";

function addressArg(contract: string): xdr.ScVal {
  return Address.fromString(contract).toScVal();
}

function invokeArgs(
  contract: string,
  functionName: string,
  args: xdr.ScVal[],
): xdr.InvokeContractArgs {
  return new xdr.InvokeContractArgs({
    contractAddress: Address.fromString(contract).toScAddress(),
    functionName,
    args,
  });
}

function addressCredential(from = WALLET_FROM): xdr.SorobanCredentials {
  return xdr.SorobanCredentials.sorobanCredentialsAddress(
    new xdr.SorobanAddressCredentials({
      address: Address.fromString(from).toScAddress(),
      nonce: xdr.Int64.fromString("1"),
      signatureExpirationLedger: 0,
      signature: xdr.ScVal.scvVoid(),
    }),
  );
}

function invokeAuthEntry(
  contract: string,
  functionName: string,
  args: xdr.ScVal[],
  options: { subInvocations?: xdr.SorobanAuthorizedInvocation[]; credential?: xdr.SorobanCredentials } = {},
): xdr.SorobanAuthorizationEntry {
  const root = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      invokeArgs(contract, functionName, args),
    ),
    subInvocations: options.subInvocations ?? [],
  });
  return new xdr.SorobanAuthorizationEntry({
    credentials: options.credential ?? addressCredential(),
    rootInvocation: root,
  });
}

function makeDeployArgs(saltByte = 7, wasmHash = config.walletWasmHash): xdr.CreateContractArgsV2 {
  const preimage = xdr.ContractIdPreimage.contractIdPreimageFromAddress(
    new xdr.ContractIdPreimageFromAddress({
      address: Address.fromString(Keypair.random().publicKey()).toScAddress(),
      salt: Buffer.alloc(32, saltByte),
    }),
  );
  return new xdr.CreateContractArgsV2({
    contractIdPreimage: preimage,
    executable: xdr.ContractExecutable.contractExecutableWasm(
      Buffer.from(wasmHash, "hex"),
    ),
    constructorArgs: [],
  });
}

function deployAuthEntry(createArgs: xdr.CreateContractArgsV2): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: addressCredential(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function:
        xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(
          createArgs,
        ),
      subInvocations: [],
    }),
  });
}

function buildInvokeTx(
  func: xdr.HostFunction,
  auth: xdr.SorobanAuthorizationEntry[],
  options: { timeout?: number; signed?: boolean } = {},
): string {
  const source = Keypair.random();
  const account = new Account(source.publicKey(), "1");
  const builder = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.invokeHostFunction({ func, auth }))
    .setTimeout(options.timeout ?? 60);
  const tx = builder.build();
  if (options.signed) tx.sign(source);
  return tx.toXDR();
}

function validTransferBody(overrides: Record<string, unknown> = {}) {
  const invoke = invokeArgs(USDC, "transfer", [
    addressArg(WALLET_FROM),
    addressArg(WALLET_TO),
    nativeToScVal(1_000_000n, { type: "i128" }),
  ]);
  const entry = invokeAuthEntry(USDC, "transfer", invoke.args());
  const xdrBody = buildInvokeTx(xdr.HostFunction.hostFunctionTypeInvokeContract(invoke), [entry]);
  return { action: "usdc-transfer", xdr: xdrBody, idempotencyKey: IDEM, ...overrides };
}

function expectValidationError(
  fn: () => unknown,
  code: RelayValidationCode,
  status = 400,
): RelayValidationError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(RelayValidationError);
    expect((error as RelayValidationError).code).toBe(code);
    expect((error as RelayValidationError).status).toBe(status);
    return error as RelayValidationError;
  }
  throw new Error(`Expected RelayValidationError ${code}`);
}

describe("parseRelayRequestBody", () => {
  it("rejects malformed bodies and unknown fields", () => {
    expectValidationError(() => parseRelayRequestBody(null), "INVALID_REQUEST");
    expectValidationError(() => parseRelayRequestBody([]), "INVALID_REQUEST");
    expectValidationError(
      () =>
        parseRelayRequestBody({
          action: "usdc-transfer",
          xdr: "A".repeat(20),
          idempotencyKey: IDEM,
          extra: true,
        }),
      "INVALID_REQUEST",
    );
  });

  it("rejects unsupported actions, bad idempotency keys and bad XDR strings", () => {
    expectValidationError(
      () =>
        parseRelayRequestBody({
          action: "mainnet-transfer",
          xdr: "A".repeat(20),
          idempotencyKey: IDEM,
        }),
      "UNSUPPORTED_ACTION",
    );
    for (const key of [undefined, "short", "bad key with spaces!!", "a".repeat(129)]) {
      expectValidationError(
        () => parseRelayRequestBody({ action: "usdc-transfer", xdr: "A".repeat(20), idempotencyKey: key }),
        "INVALID_IDEMPOTENCY_KEY",
      );
    }
    expectValidationError(
      () => parseRelayRequestBody({ action: "usdc-transfer", xdr: "short", idempotencyKey: IDEM }),
      "INVALID_XDR",
    );
    expectValidationError(
      () =>
        parseRelayRequestBody({
          action: "usdc-transfer",
          xdr: "A".repeat(20) + "!",
          idempotencyKey: IDEM,
        }),
      "INVALID_XDR",
    );
    expectValidationError(
      () =>
        parseRelayRequestBody({
          action: "usdc-transfer",
          xdr: "A".repeat(180_001),
          idempotencyKey: IDEM,
        }),
      "INVALID_XDR",
    );
  });

  it("accepts a well-formed body", () => {
    expect(
      parseRelayRequestBody({ action: "usdc-transfer", xdr: "A".repeat(20), idempotencyKey: IDEM }),
    ).toEqual({ action: "usdc-transfer", xdr: "A".repeat(20), idempotencyKey: IDEM });
  });
});

describe("validateRelayRequest", () => {
  it("accepts a valid USDC transfer and returns a summary", () => {
    const result = validateRelayRequest(validTransferBody(), config);
    expect(result.action).toBe("usdc-transfer");
    expect(result.summary).toEqual({
      action: "usdc-transfer",
      authCount: 1,
      target: USDC,
      functionName: "transfer",
    });
  });

  it("rejects unreadable XDR and fee-bump envelopes", () => {
    expectValidationError(
      () =>
        validateRelayRequest(
          { action: "usdc-transfer", xdr: "A".repeat(40), idempotencyKey: IDEM },
          config,
        ),
      "INVALID_XDR",
    );

    const source = Keypair.random();
    const tx = new TransactionBuilder(new Account(source.publicKey(), "1"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.bumpSequence({ bumpTo: "2" }))
      .setTimeout(60)
      .build();
    const feeBump = TransactionBuilder.buildFeeBumpTransaction(
      Keypair.random(),
      "200",
      tx,
      Networks.TESTNET,
    ).toXDR();
    expectValidationError(
      () =>
        validateRelayRequest(
          { action: "usdc-transfer", xdr: feeBump, idempotencyKey: IDEM },
          config,
        ),
      "UNSUPPORTED_TRANSACTION",
    );
  });

  it("rejects pre-signed envelopes", () => {
    const invoke = invokeArgs(USDC, "transfer", [
      addressArg(WALLET_FROM),
      addressArg(WALLET_TO),
      nativeToScVal(1_000_000n, { type: "i128" }),
    ]);
    const entry = invokeAuthEntry(USDC, "transfer", invoke.args());
    const signedXdr = buildInvokeTx(
      xdr.HostFunction.hostFunctionTypeInvokeContract(invoke),
      [entry],
      { signed: true },
    );
    expectValidationError(
      () =>
        validateRelayRequest(
          { action: "usdc-transfer", xdr: signedXdr, idempotencyKey: IDEM },
          config,
        ),
      "ENVELOPE_SIGNATURE_DISALLOWED",
    );
  });

  it("rejects expired envelopes with HTTP 409 and accepts no-timeout envelopes", () => {
    const invoke = invokeArgs(USDC, "transfer", [
      addressArg(WALLET_FROM),
      addressArg(WALLET_TO),
      nativeToScVal(1_000_000n, { type: "i128" }),
    ]);
    const entry = invokeAuthEntry(USDC, "transfer", invoke.args());
    const xdrBody = buildInvokeTx(
      xdr.HostFunction.hostFunctionTypeInvokeContract(invoke),
      [entry],
      { timeout: 5 },
    );
    expectValidationError(
      () =>
        validateRelayRequest(
          { action: "usdc-transfer", xdr: xdrBody, idempotencyKey: IDEM },
          config,
          Date.now() + 60_000,
        ),
      "ENVELOPE_EXPIRED",
      409,
    );

    const noTimeout = buildInvokeTx(
      xdr.HostFunction.hostFunctionTypeInvokeContract(invoke),
      [entry],
      { timeout: 0 },
    );
    expect(
      validateRelayRequest(
        { action: "usdc-transfer", xdr: noTimeout, idempotencyKey: IDEM },
        config,
        Date.now() + 60_000_000,
      ).action,
    ).toBe("usdc-transfer");
  });

  it("enforces the USDC contract, function name, argument count and types", () => {
    const badTarget = invokeArgs(ROWTOP, "transfer", [
      addressArg(WALLET_FROM),
      addressArg(WALLET_TO),
      nativeToScVal(1_000_000n, { type: "i128" }),
    ]);
    expectValidationError(
      () =>
        validateRelayRequest(
          {
            action: "usdc-transfer",
            xdr: buildInvokeTx(xdr.HostFunction.hostFunctionTypeInvokeContract(badTarget), [
              invokeAuthEntry(ROWTOP, "transfer", badTarget.args()),
            ]),
            idempotencyKey: IDEM,
          },
          config,
        ),
      "UNSUPPORTED_FUNCTION",
    );

    const badFunction = invokeArgs(USDC, "approve", [
      addressArg(WALLET_FROM),
      addressArg(WALLET_TO),
      nativeToScVal(1n, { type: "i128" }),
    ]);
    expectValidationError(
      () =>
        validateRelayRequest(
          {
            action: "usdc-transfer",
            xdr: buildInvokeTx(xdr.HostFunction.hostFunctionTypeInvokeContract(badFunction), [
              invokeAuthEntry(USDC, "approve", badFunction.args()),
            ]),
            idempotencyKey: IDEM,
          },
          config,
        ),
      "UNSUPPORTED_FUNCTION",
    );

    const cases: Array<[string, xdr.ScVal[], RelayValidationCode]> = [
      [
        "too few args",
        [addressArg(WALLET_FROM), addressArg(WALLET_TO)],
        "INVALID_ARGUMENT",
      ],
      [
        "account address as sender",
        [
          Address.fromString(Keypair.random().publicKey()).toScVal(),
          addressArg(WALLET_TO),
          nativeToScVal(1n, { type: "i128" }),
        ],
        "INVALID_ARGUMENT",
      ],
      [
        "non-address recipient",
        [
          addressArg(WALLET_FROM),
          nativeToScVal(5),
          nativeToScVal(1n, { type: "i128" }),
        ],
        "INVALID_ARGUMENT",
      ],
      [
        "zero amount",
        [
          addressArg(WALLET_FROM),
          addressArg(WALLET_TO),
          nativeToScVal(0n, { type: "i128" }),
        ],
        "INVALID_ARGUMENT",
      ],
      [
        "negative amount",
        [
          addressArg(WALLET_FROM),
          addressArg(WALLET_TO),
          nativeToScVal(-5n, { type: "i128" }),
        ],
        "INVALID_ARGUMENT",
      ],
      [
        "non-i128 amount",
        [
          addressArg(WALLET_FROM),
          addressArg(WALLET_TO),
          nativeToScVal(5),
        ],
        "INVALID_ARGUMENT",
      ],
    ];
    for (const [, args] of cases) {
      const invoke = invokeArgs(USDC, "transfer", args);
      expectValidationError(
        () =>
          validateRelayRequest(
            {
              action: "usdc-transfer",
              xdr: buildInvokeTx(xdr.HostFunction.hostFunctionTypeInvokeContract(invoke), [
                invokeAuthEntry(USDC, "transfer", args),
              ]),
              idempotencyKey: IDEM,
            },
            config,
          ),
        "INVALID_ARGUMENT",
      );
    }
  });

  it("requires address-bound authorization and rejects source-account auth", () => {
    const args = [
      addressArg(WALLET_FROM),
      addressArg(WALLET_TO),
      nativeToScVal(1_000_000n, { type: "i128" }),
    ];
    const invoke = invokeArgs(USDC, "transfer", args);
    const sourceCred = xdr.SorobanCredentials.sorobanCredentialsSourceAccount();
    const entry = invokeAuthEntry(USDC, "transfer", args, { credential: sourceCred });
    expectValidationError(
      () =>
        validateRelayRequest(
          {
            action: "usdc-transfer",
            xdr: buildInvokeTx(xdr.HostFunction.hostFunctionTypeInvokeContract(invoke), [entry]),
            idempotencyKey: IDEM,
          },
          config,
        ),
      "SOURCE_ACCOUNT_AUTH_DISALLOWED",
    );

    expectValidationError(
      () =>
        validateRelayRequest(
          {
            action: "usdc-transfer",
            xdr: buildInvokeTx(xdr.HostFunction.hostFunctionTypeInvokeContract(invoke), []),
            idempotencyKey: IDEM,
          },
          config,
        ),
      "UNSUPPORTED_TRANSACTION",
    );
  });

  it("rejects oversized authorization entries and deeply nested trees", () => {
    const args = [
      addressArg(WALLET_FROM),
      addressArg(WALLET_TO),
      nativeToScVal(1_000_000n, { type: "i128" }),
    ];
    const invoke = invokeArgs(USDC, "transfer", args);
    const func = xdr.HostFunction.hostFunctionTypeInvokeContract(invoke);

    const nineEntries = Array.from({ length: 9 }, () => invokeAuthEntry(USDC, "transfer", args));
    expectValidationError(
      () =>
        validateRelayRequest(
          { action: "usdc-transfer", xdr: buildInvokeTx(func, nineEntries), idempotencyKey: IDEM },
          config,
        ),
      "UNSUPPORTED_TRANSACTION",
    );

    let nested = invokeAuthEntry(USDC, "transfer", args);
    for (let depth = 0; depth < 9; depth += 1) {
      nested = invokeAuthEntry(USDC, "transfer", args, {
        subInvocations: [nested.rootInvocation()],
      });
    }
    expectValidationError(
      () =>
        validateRelayRequest(
          { action: "usdc-transfer", xdr: buildInvokeTx(func, [nested]), idempotencyKey: IDEM },
          config,
        ),
      "UNSUPPORTED_TRANSACTION",
    );
  });

  it("rejects mixed or non-invoke operations", () => {
    const source = Keypair.random();
    const account = new Account(source.publicKey(), "1");
    const tx = new TransactionBuilder(account, {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.bumpSequence({ bumpTo: "2" }))
      .setTimeout(60)
      .build();

    const args = [
      addressArg(WALLET_FROM),
      addressArg(WALLET_TO),
      nativeToScVal(1_000_000n, { type: "i128" }),
    ];
    const invoke = invokeArgs(USDC, "transfer", args);
    const twoOpTx = new TransactionBuilder(new Account(source.publicKey(), "2"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.invokeHostFunction({
          func: xdr.HostFunction.hostFunctionTypeInvokeContract(invoke),
          auth: [invokeAuthEntry(USDC, "transfer", args)],
        }),
      )
      .addOperation(Operation.bumpSequence({ bumpTo: "3" }))
      .setTimeout(60)
      .build();

    expectValidationError(
      () =>
        validateRelayRequest(
          { action: "usdc-transfer", xdr: tx.toXDR(), idempotencyKey: IDEM },
          config,
        ),
      "UNSUPPORTED_TRANSACTION",
    );
    expectValidationError(
      () =>
        validateRelayRequest(
          { action: "usdc-transfer", xdr: twoOpTx.toXDR(), idempotencyKey: IDEM },
          config,
        ),
      "UNSUPPORTED_TRANSACTION",
    );
  });

  it("allows only allowlisted Rowtop actions with the right arity", () => {
    const args = [
      addressArg(WALLET_FROM),
      nativeToScVal(1_000n, { type: "i128" }),
      nativeToScVal(60),
      addressArg(WALLET_TO),
    ];
    const invoke = invokeArgs(ROWTOP, "propose", args);
    const result = validateRelayRequest(
      {
        action: "rowtop-action",
        xdr: buildInvokeTx(xdr.HostFunction.hostFunctionTypeInvokeContract(invoke), [
          invokeAuthEntry(ROWTOP, "propose", args),
        ]),
        idempotencyKey: IDEM,
      },
      config,
    );
    expect(result.summary.functionName).toBe("propose");
    expect(result.summary.target).toBe(ROWTOP);

    const unknownFn = invokeArgs(ROWTOP, "withdraw", args);
    expectValidationError(
      () =>
        validateRelayRequest(
          {
            action: "rowtop-action",
            xdr: buildInvokeTx(xdr.HostFunction.hostFunctionTypeInvokeContract(unknownFn), [
              invokeAuthEntry(ROWTOP, "withdraw", args),
            ]),
            idempotencyKey: IDEM,
          },
          config,
        ),
      "UNSUPPORTED_FUNCTION",
    );

    const wrongArity = invokeArgs(ROWTOP, "accept", [addressArg(WALLET_FROM), addressArg(WALLET_TO)]);
    expectValidationError(
      () =>
        validateRelayRequest(
          {
            action: "rowtop-action",
            xdr: buildInvokeTx(xdr.HostFunction.hostFunctionTypeInvokeContract(wrongArity), [
              invokeAuthEntry(ROWTOP, "accept", [
                addressArg(WALLET_FROM),
                addressArg(WALLET_TO),
              ]),
            ]),
            idempotencyKey: IDEM,
          },
          config,
        ),
      "INVALID_ARGUMENT",
    );

    const wrongContract = invokeArgs(USDC, "propose", args);
    expectValidationError(
      () =>
        validateRelayRequest(
          {
            action: "rowtop-action",
            xdr: buildInvokeTx(xdr.HostFunction.hostFunctionTypeInvokeContract(wrongContract), [
              invokeAuthEntry(USDC, "propose", args),
            ]),
            idempotencyKey: IDEM,
          },
          config,
        ),
      "UNSUPPORTED_FUNCTION",
    );
  });

  it("allows the nested USDC transfer inside a Rowtop funding authorization", () => {
    const fundArgs = [
      nativeToScVal(1n, { type: "u64" }),
      nativeToScVal(700_000_000n, { type: "i128" }),
    ];
    const transfer = invokeArgs(USDC, "transfer", [
      addressArg(WALLET_FROM),
      addressArg(WALLET_TO),
      nativeToScVal(593_184_545n, { type: "i128" }),
    ]);
    const transferRoot = new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        transfer,
      ),
      subInvocations: [],
    });
    const fundInvoke = invokeArgs(ROWTOP, "fund", fundArgs);
    const result = validateRelayRequest(
      {
        action: "rowtop-action",
        xdr: buildInvokeTx(xdr.HostFunction.hostFunctionTypeInvokeContract(fundInvoke), [
          invokeAuthEntry(ROWTOP, "fund", fundArgs, { subInvocations: [transferRoot] }),
        ]),
        idempotencyKey: IDEM,
      },
      config,
    );
    expect(result.summary.functionName).toBe("fund");

    const otherContract = invokeArgs(WALLET_FROM, "transfer", [
      addressArg(WALLET_FROM),
      addressArg(WALLET_TO),
      nativeToScVal(1n, { type: "i128" }),
    ]);
    const otherRoot = new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        otherContract,
      ),
      subInvocations: [],
    });
    expectValidationError(
      () =>
        validateRelayRequest(
          {
            action: "rowtop-action",
            xdr: buildInvokeTx(xdr.HostFunction.hostFunctionTypeInvokeContract(fundInvoke), [
              invokeAuthEntry(ROWTOP, "fund", fundArgs, { subInvocations: [otherRoot] }),
            ]),
            idempotencyKey: IDEM,
          },
          config,
        ),
      "UNSUPPORTED_FUNCTION",
    );
  });

  it("validates wallet deploys against the configured WASM hash and auth tree", () => {
    const createArgs = makeDeployArgs();
    const func = xdr.HostFunction.hostFunctionTypeCreateContractV2(createArgs);
    const validXdr = buildInvokeTx(func, [deployAuthEntry(createArgs)]);
    const result = validateRelayRequest(
      { action: "wallet-deploy", xdr: validXdr, idempotencyKey: IDEM },
      config,
    );
    expect(result.summary).toEqual({
      action: "wallet-deploy",
      authCount: 1,
      target: "wallet-wasm",
    });

    const wrongHashArgs = makeDeployArgs(7, "f".repeat(64));
    expectValidationError(
      () =>
        validateRelayRequest(
          {
            action: "wallet-deploy",
            xdr: buildInvokeTx(xdr.HostFunction.hostFunctionTypeCreateContractV2(wrongHashArgs), [
              deployAuthEntry(wrongHashArgs),
            ]),
            idempotencyKey: IDEM,
          },
          config,
        ),
      "UNSUPPORTED_FUNCTION",
    );

    const mismatchedAuthArgs = makeDeployArgs(9);
    expectValidationError(
      () =>
        validateRelayRequest(
          {
            action: "wallet-deploy",
            xdr: buildInvokeTx(func, [deployAuthEntry(mismatchedAuthArgs)]),
            idempotencyKey: IDEM,
          },
          config,
        ),
      "UNSUPPORTED_TRANSACTION",
    );

    const args = [addressArg(WALLET_FROM)];
    const invoke = invokeArgs(ROWTOP, "accept", args);
    expectValidationError(
      () =>
        validateRelayRequest(
          {
            action: "wallet-deploy",
            xdr: buildInvokeTx(xdr.HostFunction.hostFunctionTypeInvokeContract(invoke), [
              invokeAuthEntry(ROWTOP, "accept", args),
            ]),
            idempotencyKey: IDEM,
          },
          config,
        ),
      "UNSUPPORTED_FUNCTION",
    );

    const assetExecutable = new xdr.CreateContractArgsV2({
      contractIdPreimage: makeDeployArgs().contractIdPreimage(),
      executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
      constructorArgs: [],
    });
    expectValidationError(
      () =>
        validateRelayRequest(
          {
            action: "wallet-deploy",
            xdr: buildInvokeTx(xdr.HostFunction.hostFunctionTypeCreateContractV2(assetExecutable), [
              deployAuthEntry(assetExecutable),
            ]),
            idempotencyKey: IDEM,
          },
          config,
        ),
      "UNSUPPORTED_FUNCTION",
    );
  });

  it("rejects deploy action with a non-create-contract function", () => {
    const invoke = invokeArgs(USDC, "transfer", [
      addressArg(WALLET_FROM),
      addressArg(WALLET_TO),
      nativeToScVal(1n, { type: "i128" }),
    ]);
    expectValidationError(
      () =>
        validateRelayRequest(
          {
            action: "wallet-deploy",
            xdr: buildInvokeTx(xdr.HostFunction.hostFunctionTypeInvokeContract(invoke), [
              invokeAuthEntry(USDC, "transfer", invoke.args()),
            ]),
            idempotencyKey: IDEM,
          },
          config,
        ),
      "UNSUPPORTED_FUNCTION",
    );
  });

  it("provides safe user-facing messages for validation codes", () => {
    expect(relayErrorMessageFor("ENVELOPE_EXPIRED")).toContain("kedaluwarsa");
    expect(relayErrorMessageFor("INVALID_XDR")).toContain("tidak dapat dibaca");
    expect(relayErrorMessageFor("UNSUPPORTED_FUNCTION")).toContain("tidak termasuk");
    expect(relayErrorMessageFor("INVALID_REQUEST")).toContain("tidak valid");
  });
});
