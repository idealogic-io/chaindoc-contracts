// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "./ChainDocNotary.sol";

contract ChainDocNotaryMock is ChainDocNotary {
    function testVersion() external pure returns (uint256) { return 21; }
}