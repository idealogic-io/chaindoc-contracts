// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";

contract ChainDocNotary is Initializable, AccessControlUpgradeable, UUPSUpgradeable {
    bytes32 public constant BACKEND_ROLE = keccak256("BACKEND_ROLE");
    bytes32 public constant UPGRADER_ROLE = keccak256("UPGRADER_ROLE");

    uint256 public constant MAX_PROOFS = 50;

    enum Status {
        None,
        Published,
        Verified
    }

    struct Proof {
        string messageHash;
        string signedMessage;
        string signatureImageHash;
    }

    struct Version {
        uint256 documentId;
        uint256 versionId;
        string  versionLabel;
        string  documentHash;
        Status  status;
        uint64  publishedAt;
        uint64  verifiedAt;
        Proof[] proofs;
    }

    struct Meta {
        uint256 documentId;
        uint256 versionId;
        string  versionLabel;
        string  documentHash;
        uint8   status;
        uint64  publishedAt;
        uint64  verifiedAt;
        uint256 proofsCount;
    }

    mapping(uint256 => Version) private _versions;
    mapping(uint256 => uint256[]) private _docVersions;

    uint256[] private _publishedVersions;
    mapping(uint256 => uint256) private _publishedPos;

    uint256[] private _verifiedVersions;
    mapping(uint256 => uint256) private _verifiedPos;

    event VersionPublished(
        uint256 indexed documentId,
        uint256 indexed versionId,
        string versionLabel,
        string documentHash,
        uint256 publishedAt
    );

    event VersionVerified(
        uint256 indexed versionId,
        uint256 proofsCount,
        uint256 verifiedAt
    );

    error VersionAlreadyExists(uint256 versionId);
    error VersionNotFound(uint256 versionId);
    error InvalidStatus(uint256 versionId, Status actual);
    error TooManyProofs(uint256 got, uint256 maxAllowed);

    function initialize(address admin, address backend, address upgrader) public initializer {
        __AccessControl_init();
        __UUPSUpgradeable_init();

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        if (backend != address(0)) {
            _grantRole(BACKEND_ROLE, backend);
        }
        if (upgrader != address(0)) {
            _grantRole(UPGRADER_ROLE, upgrader);
        }
    }

    function _authorizeUpgrade(address newImplementation)
        internal
        override
        onlyRole(UPGRADER_ROLE)
    {}

    function publish(
        uint256 documentId,
        uint256 versionId,
        string calldata versionLabel,
        string calldata documentHash
    ) external onlyRole(BACKEND_ROLE) {
        if (exists(versionId)) revert VersionAlreadyExists(versionId);

        Version storage v = _versions[versionId];
        v.documentId   = documentId;
        v.versionId    = versionId;
        v.versionLabel = versionLabel;
        v.documentHash = documentHash;
        v.status       = Status.Published;
        v.publishedAt  = uint64(block.timestamp);

        _docVersions[documentId].push(versionId);

        _publishedPos[versionId] = _publishedVersions.length + 1;
        _publishedVersions.push(versionId);

        emit VersionPublished(documentId, versionId, versionLabel, documentHash, block.timestamp);
    }

    function verifyVersion(
        uint256 versionId,
        Proof[] calldata proofs
    ) external onlyRole(BACKEND_ROLE) {
        Version storage v = _versions[versionId];
        if (v.status == Status.None) revert VersionNotFound(versionId);
        if (v.status != Status.Published) revert InvalidStatus(versionId, v.status);

        if (proofs.length > MAX_PROOFS) revert TooManyProofs(proofs.length, MAX_PROOFS);

        delete v.proofs;
        for (uint256 i = 0; i < proofs.length; i++) {
            v.proofs.push();
            Proof storage p = v.proofs[i];
            p.messageHash = proofs[i].messageHash;
            p.signedMessage = proofs[i].signedMessage;
            p.signatureImageHash = proofs[i].signatureImageHash;
        }

        v.status = Status.Verified;
        v.verifiedAt = uint64(block.timestamp);

        _removeFromPublished(versionId);

        _verifiedPos[versionId] = _verifiedVersions.length + 1;
        _verifiedVersions.push(versionId);

        emit VersionVerified(versionId, proofs.length, block.timestamp);
    }

    function exists(uint256 versionId) public view returns (bool) {
        return _versions[versionId].status != Status.None;
    }

    function getStatus(uint256 versionId) external view returns (uint8) {
        Version storage v = _versions[versionId];
        if (v.status == Status.None) revert VersionNotFound(versionId);
        return uint8(v.status);
    }

    function getVersionMeta(uint256 versionId) public view returns (Meta memory m) {
        Version storage v = _versions[versionId];
        if (v.status == Status.None) revert VersionNotFound(versionId);
        m = Meta({
            documentId: v.documentId,
            versionId: v.versionId,
            versionLabel: v.versionLabel,
            documentHash: v.documentHash,
            status: uint8(v.status),
            publishedAt: v.publishedAt,
            verifiedAt: v.verifiedAt,
            proofsCount: v.proofs.length
        });
    }

    function getVersionFull(uint256 versionId) external view returns (Meta memory, Proof[] memory) {
        Version storage v = _versions[versionId];
        if (v.status == Status.None) revert VersionNotFound(versionId);

        Meta memory meta = getVersionMeta(versionId);

        Proof[] memory proofsMem = new Proof[](v.proofs.length);
        for (uint256 i = 0; i < v.proofs.length; i++) {
            proofsMem[i] = Proof({
                messageHash: v.proofs[i].messageHash,
                signedMessage: v.proofs[i].signedMessage,
                signatureImageHash: v.proofs[i].signatureImageHash
            });
        }
        return (meta, proofsMem);
    }

    function getProofs(
        uint256 versionId,
        uint256 offset,
        uint256 limit
    ) external view returns (Proof[] memory slice) {
        Version storage v = _versions[versionId];
        if (v.status == Status.None) revert VersionNotFound(versionId);
        (uint256 from, uint256 to) = _clampRange(offset, limit, v.proofs.length);
        slice = new Proof[](to - from);
        for (uint256 i = 0; i < slice.length; i++) {
            Proof storage ps = v.proofs[from + i];
            slice[i] = Proof({
                messageHash: ps.messageHash,
                signedMessage: ps.signedMessage,
                signatureImageHash: ps.signatureImageHash
            });
        }
    }

    function getProof(
        uint256 versionId,
        uint256 index
    ) external view returns (Proof memory) {
        Version storage v = _versions[versionId];
        if (v.status == Status.None) revert VersionNotFound(versionId);
        require(index < v.proofs.length, "index out of bounds");

        Proof storage ps = v.proofs[index];
        return Proof({
            messageHash: ps.messageHash,
            signedMessage: ps.signedMessage,
            signatureImageHash: ps.signatureImageHash
        });
    }

    function getDocumentVersionsCount(uint256 documentId) external view returns (uint256) {
        return _docVersions[documentId].length;
    }

    function getDocumentVersions(
        uint256 documentId,
        uint256 offset,
        uint256 limit
    ) external view returns (uint256[] memory) {
        uint256[] storage ids = _docVersions[documentId];
        (uint256 from, uint256 to) = _clampRange(offset, limit, ids.length);
        uint256[] memory out = new uint256[](to - from);
        for (uint256 i = 0; i < out.length; i++) {
            out[i] = ids[from + i];
        }
        return out;
    }

    function getPublishedCount() external view returns (uint256) {
        return _publishedVersions.length;
    }

    function getPublishedVersions(
        uint256 offset,
        uint256 limit
    ) external view returns (uint256[] memory) {
        return _sliceUintArray(_publishedVersions, offset, limit);
    }

    function getVerifiedCount() external view returns (uint256) {
        return _verifiedVersions.length;
    }

    function getVerifiedVersions(
        uint256 offset,
        uint256 limit
    ) external view returns (uint256[] memory) {
        return _sliceUintArray(_verifiedVersions, offset, limit);
    }

    function getVersionsMetaBatch(
        uint256[] calldata versionIds
    ) external view returns (Meta[] memory metas) {
        metas = new Meta[](versionIds.length);
        for (uint256 i = 0; i < versionIds.length; i++) {
            metas[i] = getVersionMeta(versionIds[i]);
        }
    }

    function _removeFromPublished(uint256 versionId) internal {
        uint256 pos = _publishedPos[versionId];
        if (pos == 0) return;
        uint256 idx = pos - 1;
        uint256 lastIdx = _publishedVersions.length - 1;

        if (idx != lastIdx) {
            uint256 lastId = _publishedVersions[lastIdx];
            _publishedVersions[idx] = lastId;
            _publishedPos[lastId] = idx + 1;
        }
        _publishedVersions.pop();
        delete _publishedPos[versionId];
    }

    function _sliceUintArray(
        uint256[] storage arr,
        uint256 offset,
        uint256 limit
    ) internal view returns (uint256[] memory) {
        (uint256 from, uint256 to) = _clampRange(offset, limit, arr.length);
        uint256[] memory out = new uint256[](to - from);
        for (uint256 i = 0; i < out.length; i++) {
            out[i] = arr[from + i];
        }
        return out;
    }

    function _clampRange(
        uint256 offset,
        uint256 limit,
        uint256 length
    ) internal pure returns (uint256 from, uint256 to) {
        if (offset > length) offset = length;
        if (limit == 0) limit = length - offset;
        to = offset + limit;
        if (to > length) to = length;
        from = offset;
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(AccessControlUpgradeable)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }

    uint256[44] private __gap;
}
